import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import type { TablesInsert } from "@/lib/database.types";
import { numbersIn, parseInbound, type InboundEmail } from "@/lib/hub/inbound-parse";
import { afterQuoteChange } from "@/lib/hub/quote-sync";
import { putObject } from "@/lib/storage";
import { findAdvisor, zohoConfigured } from "@/lib/zoho/client";
import { INBOX_PAGE, listInbox, mailboxConfigured, openInbox, originalEmail, type InboxItem } from "@/lib/zoho/mail";

type Service = ReturnType<typeof createServiceClient>;

/** Emails read in one run; the rest wait for the next one, two minutes later. */
const PER_RUN = 40;
const MAX_PAGES = 10;
const DAY = 86_400_000;
const FILE_TRIES = 5;

export type InboundRun = { configured: boolean; read: number; placed: number; error?: string };

/**
 * Looks at the reservations mailbox: every email since the last look, oldest
 * first. An answer from the advisor or a person in copy joins its request; a
 * newsletter or an automatic answer is left out; the rest wait in Admin →
 * Quotes → Emails to assign. The mailbox itself is never changed. Never throws.
 */
export async function readMailbox(): Promise<InboundRun> {
  const out: InboundRun = { configured: mailboxConfigured(), read: 0, placed: 0 };
  if (!out.configured) return out;
  const supabase = createServiceClient();
  const { data: states, error: claimError } = await supabase.rpc("hub_mailbox_claim");
  const state = states?.[0];
  // Nothing back: another run is still working.
  if (claimError || !state) return out;

  const began = Date.now();
  let finished = false;
  try {
    const box = await openInbox();
    if (!box.ok) throw new Error(box.message);
    // A day of overlap: an email that arrived late or was missed is still found, and a known one is skipped by its id.
    const since = Math.max(Date.parse(state.started_at), state.last_ok_at ? Date.parse(state.last_ok_at) - DAY : 0);
    const fresh = await newItems(supabase, box.data, since);
    const quotes = new Set<number>();
    for (const item of fresh.slice(0, PER_RUN)) {
      const raw = await originalEmail(box.data.accountId, item.messageId);
      // Zoho is slow or down: this one and the rest are read next time.
      if (!raw.ok && !raw.gone) throw new Error(raw.message);
      const quote = await takeIn(supabase, item, raw.ok ? await parseInbound(raw.data).catch(() => null) : null);
      out.read++;
      if (quote) {
        out.placed++;
        quotes.add(quote);
      }
    }
    await savePendingFiles(supabase, box.data.accountId);
    for (const id of quotes) await afterQuoteChange(id);
    await supabase.rpc("hub_inbound_clean");
    finished = fresh.length <= PER_RUN;
  } catch (e) {
    out.error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    console.error("readMailbox", out.error);
  }
  await supabase.from("hub_mailbox_state").update({ claimed_at: null, last_error: out.error ?? null, ...(finished ? { last_ok_at: new Date(began).toISOString() } : {}) }).eq("id", true);
  return out;
}

async function newItems(supabase: Service, box: { accountId: string; folderId: string }, since: number): Promise<InboxItem[]> {
  const fresh: InboxItem[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const listed = await listInbox(box, page * INBOX_PAGE + 1);
    if (!listed.ok) throw new Error(listed.message);
    const recent = listed.data.filter((m) => Number(m.receivedTime) >= since);
    if (recent.length) {
      const { data: known, error } = await supabase.from("hub_inbound_emails").select("zoho_id").in("zoho_id", recent.map((m) => m.messageId));
      if (error) throw new Error(error.message);
      const ids = new Set((known ?? []).map((k) => k.zoho_id));
      fresh.push(...recent.filter((m) => !ids.has(m.messageId)));
    }
    if (listed.data.length < INBOX_PAGE || recent.length < listed.data.length) break;
  }
  return fresh.sort((a, b) => Number(a.receivedTime) - Number(b.receivedTime));
}

/** The request an email is about: its thread first, then an email already on a request, then the number in its subject. */
async function requestOf(supabase: Service, mail: InboundEmail): Promise<number | null> {
  if (mail.marks.length) {
    const { data } = await supabase.from("hub_quote_requests").select("id").in("email_mark", mail.marks).limit(2);
    if (data?.length === 1) return data[0].id;
  }
  if (mail.references.length) {
    const { data } = await supabase.from("hub_inbound_emails").select("quote_id").in("message_id", mail.references).not("quote_id", "is", null).limit(20);
    const ids = [...new Set((data ?? []).map((r) => r.quote_id!))];
    if (ids.length === 1) return ids[0];
  }
  const { requests, bookings } = numbersIn(mail.subject);
  const [byId, byNumber] = await Promise.all([
    requests.length ? supabase.from("hub_quote_requests").select("id").in("id", requests) : { data: [] },
    bookings.length ? supabase.from("hub_quote_requests").select("id").in("zoho_deal_number", bookings) : { data: [] },
  ]);
  const ids = [...new Set([...(byId.data ?? []), ...(byNumber.data ?? [])].map((r) => r.id))];
  // Two different requests in one subject: a person decides.
  return ids.length === 1 ? ids[0] : null;
}

/** Writes one email down and, when it is an answer on a request, puts it there. The request's id if so. */
async function takeIn(supabase: Service, item: InboxItem, mail: InboundEmail | null): Promise<number | null> {
  const base = { zoho_id: item.messageId, received_at: new Date(Number(item.receivedTime)).toISOString() };
  const save = async (row: Partial<TablesInsert<"hub_inbound_emails">>) => {
    const { data, error } = await supabase.from("hub_inbound_emails").upsert({ ...base, ...row }, { onConflict: "zoho_id", ignoreDuplicates: true }).select("id").maybeSingle();
    if (error) throw new Error(error.message);
    return data?.id ?? null;
  };

  if (!mail) {
    await save({ subject: (item.subject ?? "").slice(0, 500), from_email: /[^@\s<]+@[^@\s>]+/.exec(item.fromAddress ?? "")?.[0].toLowerCase() ?? null, full_text: "", warning: "The Hub could not read this email. Open it in the mailbox." });
    return null;
  }
  const ours = [env.smtp?.sender.toLowerCase(), env.quoteReplyTo].includes(mail.fromEmail ?? "");
  if (ours || mail.automatic) {
    await save({ state: "ignored" });
    return null;
  }

  const quote = await requestOf(supabase, mail);

  const { data: senders, error } = quote && mail.fromEmail ? await supabase.rpc("hub_quote_sender", { p_quote: quote, p_email: mail.fromEmail }) : { data: null, error: null };
  if (error) throw new Error(error.message);
  const isTheirs = Boolean(senders?.length) && !mail.forged;
  const known = isTheirs ? { known_as: "hub", user_id: null } : await whoIs(supabase, mail.fromEmail);

  // A newsletter. What an advisor writes to a group address (sales@) carries the same marks, so people we know stay.
  if (!quote && mail.bulk && !known.known_as) {
    await save({ state: "ignored" });
    return null;
  }

  // More of a conversation the team already said is not about a request, from someone who is not an advisor.
  if (!quote && !known.known_as && mail.references.length) {
    const { count } = await supabase.from("hub_inbound_emails").select("id", { count: "exact", head: true }).in("message_id", mail.references).eq("state", "dismissed");
    if (count) {
      await save({ state: "ignored" });
      return null;
    }
  }

  const id = await save({
    message_id: mail.messageId,
    from_email: mail.fromEmail,
    from_name: mail.fromName,
    subject: mail.subject,
    body: mail.body,
    full_text: mail.full,
    attachments: mail.files.map(({ name, type, size }) => ({ name, type, size })),
    ...known,
    suggested_quote_id: quote,
    warning: mail.forged ? "The Hub could not confirm that this address really sent the email. Check it before you use it." : quote && !isTheirs ? "It answers a request, but the sender is neither the advisor nor someone in copy." : null,
  });
  if (!id || !quote || !isTheirs) return null;
  const { error: placeError } = await supabase.rpc("hub_inbound_place", { p_email: id, p_quote: quote });
  if (placeError) {
    // It stays in "Emails to assign" with this request suggested.
    console.error("hub_inbound_place", placeError.message);
    return null;
  }
  // Files that do not copy now are tried again on the next runs; the message is already there.
  if (mail.files.length) await saveFiles(supabase, id, quote, mail).catch((e) => console.error("inbound files", id, e instanceof Error ? e.message : e));
  // No email to QUOTE_STAFF_EMAILS: the answer itself is already in the team's inbox. The bell tells the rest.
  return quote;
}

async function whoIs(supabase: Service, email: string | null): Promise<{ known_as: string | null; user_id: string | null }> {
  if (!email) return { known_as: null, user_id: null };
  const { data } = await supabase.rpc("hub_find_account_by_email", { p_email: email });
  const userId = data?.[0]?.user_id;
  if (userId) {
    const { data: p } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
    return p?.role === "agent" ? { known_as: "hub", user_id: userId } : { known_as: null, user_id: null };
  }
  const inZoho = zohoConfigured() ? await findAdvisor(email) : null;
  return { known_as: inZoho?.ok && inZoho.data ? "zoho" : null, user_id: null };
}

/** Copies the files of a placed email to the request. The same file is never kept twice. */
async function saveFiles(supabase: Service, emailId: number, quoteId: number, mail: Pick<InboundEmail, "files">): Promise<void> {
  const { data: message } = await supabase.from("hub_quote_messages").select("id").eq("inbound_id", emailId).maybeSingle();
  for (const [n, file] of mail.files.entries()) {
    const path = `documents/quotes/${quoteId}/email-${emailId}-${n + 1}${/\.[A-Za-z0-9]{1,8}$/.exec(file.name)?.[0].toLowerCase() ?? ""}`;
    await putObject("private", path, file.content, file.type);
    const { error } = await supabase.from("hub_quote_files").upsert({ quote_id: quoteId, message_id: message?.id ?? null, inbound_id: emailId, name: file.name, size: file.size, path }, { onConflict: "path", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  await supabase.from("hub_inbound_emails").update({ files_pending: false }).eq("id", emailId);
}

/** Files of emails a person assigned, and any that did not copy the first time. After five tries the team gets a note instead. */
async function savePendingFiles(supabase: Service, accountId: string, only?: number): Promise<void> {
  let query = supabase.from("hub_inbound_emails").select("id, zoho_id, quote_id, files_tries, from_name, from_email, subject").eq("files_pending", true).not("quote_id", "is", null);
  if (only) query = query.eq("id", only);
  const { data: rows } = await query.order("id").limit(10);
  for (const row of rows ?? []) {
    try {
      const raw = await originalEmail(accountId, row.zoho_id);
      if (!raw.ok) throw new Error(raw.message);
      await saveFiles(supabase, row.id, row.quote_id!, await parseInbound(raw.data));
    } catch (e) {
      console.error("inbound files", row.id, e instanceof Error ? e.message : e);
      const tries = row.files_tries + 1;
      await supabase.from("hub_inbound_emails").update({ files_tries: tries, ...(tries >= FILE_TRIES ? { files_pending: false } : {}) }).eq("id", row.id);
      if (tries >= FILE_TRIES) await supabase.from("hub_quote_staff_notes").insert({ quote_id: row.quote_id!, body: `The files of the email “${row.subject.slice(0, 200)}” from ${row.from_name || row.from_email || "the advisor"} could not be copied here. Open that email in the mailbox to see them.` });
    }
  }
}

/** Right after a person assigns an email: its files, without waiting for the next look. Never throws. */
export async function copyFilesOf(emailId: number): Promise<void> {
  try {
    const box = await openInbox();
    if (box.ok) await savePendingFiles(createServiceClient(), box.data.accountId, emailId);
  } catch (e) {
    console.error("copyFilesOf", e instanceof Error ? e.message : e);
  }
}

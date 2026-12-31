import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import { mailConfigured, sendMail } from "@/lib/mail";
import { readPayload, renderNotificationHtml, renderNotificationText } from "@/lib/hub/email-templates";
import { issueQuoteLink, quoteAccessOf } from "@/lib/hub/quote-link";
import { LINK_NOTE } from "@/lib/hub/quote-link-token";
import { colleagueOf } from "@/lib/hub/quote-colleagues";
import { deskEmailOf, renderDeskDigestHtml, renderDeskDigestText } from "@/lib/hub/quote-desk";
import { prepareColleagueEmail } from "@/lib/hub/quote-colleague-email";
import { zohoConfigured } from "@/lib/zoho/client";

const MAX_TRIES = 5;
/** After a failed try: 10 minutes, 40, then 2 h 40 and 10 h 40, so an outage of the mailbox does not use up the five tries. */
const retryAt = (attempt: number) => new Date(Date.now() + 10 * 60_000 * 4 ** (attempt - 1)).toISOString();
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The same id on every try of the same email. If an email is ever sent
 * twice (it left, and the Hub could not write that down), mail servers that
 * drop repeats by Message-ID show the person one copy.
 */
export function messageId(name: string, appUrl: string): string {
  let host = "agents-hub.local";
  try {
    host = new URL(appUrl).hostname || host;
  } catch {}
  return `<hub-${name}@${host}>`;
}

/** What every email of one request refers to. The random part is known only to people who received one. */
export const threadMark = (mark: string, appUrl: string) => messageId(`thread-${mark}`, appUrl);

/** An advisor's email about a request, or a copy of one: the request it is about. Emails to the team open Admin and are not part of the thread. */
function threadQuote(row: { kind: string; payload: unknown }): number | null {
  const href = (row.payload as { href?: unknown } | null)?.href;
  const m = row.kind === "quote" && typeof href === "string" ? /^\/quotes\/(\d{1,15})$/.exec(href) : null;
  return m ? Number(m[1]) : null;
}

/** The request any quote email is about, whether it goes to the advisor or to the team. */
function quoteOf(row: { kind: string; payload: unknown }): number | null {
  const href = (row.payload as { href?: unknown } | null)?.href;
  const m = row.kind === "quote" && typeof href === "string" ? /^\/(?:admin\/)?quotes\/(\d{1,15})$/.exec(href) : null;
  return m ? Number(m[1]) : null;
}

/** How long an email about a request waits for its Booking number. */
const WAIT_FOR_NUMBER = 5 * 60_000;

/**
 * An email is written before Zoho has answered, so it says "Request #1007", the Hub's own
 * count. That count runs close to Zoho's (Booking-1006) and reads like a wrong Booking
 * number. When the email leaves, the real number goes in its place.
 */
export function withBookingNumber(text: string, quoteId: number, number: string): string {
  const own = `Request #${quoteId}`;
  if (text !== own && !text.endsWith(` · ${own}`)) return text;
  return text.slice(0, -own.length) + number;
}

export type FlushResult = { configured: boolean; sent: number; failed: number };

/**
 * Sends emails waiting in hub_email_outbox, one message per person: nobody
 * sees another advisor's address. Never throws. A failure stays in the queue
 * and is tried again (5 times, further apart each time) by /api/cron/outbox.
 *
 * The database decides what may leave (claim_hub_email_outbox): announcements
 * an advisor has since unsubscribed from are skipped, and once the Hub has sent
 * HUB_DAILY_EMAIL_CAP emails in a UTC day, announcements wait for the next
 * day. Emails about quotes and system emails are always sent.
 *
 * `kind: "quote"` is used right after a change to a quote, so the person hears
 * about it within seconds; announcements go out in batches from the cron.
 */
export async function flushOutbox(opts: { kind?: "quote" | "announcement" | "system"; limit?: number } = {}): Promise<FlushResult> {
  const out: FlushResult = { configured: mailConfigured(), sent: 0, failed: 0 };
  if (!out.configured) return out;
  try {
    const supabase = createServiceClient();
    const { data: rows, error } = await supabase.rpc("claim_hub_email_outbox", { p_limit: opts.limit ?? 25, ...(opts.kind ? { p_kind: opts.kind } : {}), p_daily_cap: env.dailyEmailCap });
    if (error || !rows?.length) return out;
    const appUrl = env.appUrl.replace(/\/+$/, "");
    for (const row of rows) {
      let left = false;
      try {
        const about = quoteOf(row);
        const threadId = threadQuote(row);
        let number = "";
        let thread: { subject: string; mark: string; reply_to: string | null } | undefined;
        if (about) {
          const wait = zohoConfigured() && Date.now() - Date.parse(row.created_at) < WAIT_FOR_NUMBER;
          const { data: quote, error: quoteError } = await supabase.from("hub_quote_requests").select("zoho_deal_number").eq("id", about).maybeSingle();
          if (quoteError) throw new Error(quoteError.message);
          number = quote?.zoho_deal_number ?? "";
          if (threadId) {
            const { data, error: threadError } = await supabase.rpc("hub_quote_email_thread", { p_quote: threadId, p_wait: wait });
            if (threadError) throw new Error(threadError.message);
            thread = data?.[0];
          }
          if (wait && !number && !thread) {
            // Not a failed try: it goes out in a minute, with the number or, after five, without it.
            await supabase.from("hub_email_outbox").update({ claimed_at: null, attempts: row.attempts - 1, not_before: new Date(Date.now() + 60_000).toISOString() }).eq("id", row.id);
            continue;
          }
        }
        let unsubscribeUrl: string | null = null;
        if (row.kind === "announcement" && row.user_id) {
          const { data: token } = await supabase.rpc("hub_unsubscribe_token", { p_user: row.user_id });
          if (token) unsubscribeUrl = `${appUrl}/unsubscribe?t=${token}`;
        }
        // Still no number: the team is told so in as many words.
        if (about && !number && !threadId) number = `Hub request #${about}, no Booking number yet`;
        let payload = readPayload(row.payload);
        if (about && number && payload.ref) payload.ref = withBookingNumber(payload.ref, about, number);
        let extra: { unsubscribeLabel?: string; footer?: string } = {};
        // An email about a request the team created: its button is a link made now, for
        // this email only. It opens that one request for 5 days, and replaces any earlier link.
        const access = row.user_id ? quoteAccessOf(row.payload) : null;
        if (access) {
          const link = await issueQuoteLink(supabase, access, row.id);
          if (link) {
            payload.href = link;
            payload.body = [payload.body, LINK_NOTE].filter(Boolean).join("\n\n");
          }
        }
        // A copy for a person in copy on a quote: their own read-only link, who added them, and a
        // one-click way out. Someone taken out of copy in the meantime gets nothing.
        const colleague = row.user_id ? null : colleagueOf(row.payload);
        if (colleague) {
          const copy = await prepareColleagueEmail(supabase, colleague, row.id, { ...payload, intro: (row.payload as { intro?: unknown } | null)?.intro === true }, appUrl);
          if (!copy) {
            await supabase.from("hub_email_outbox").update({ status: "skipped", claimed_at: null, last_error: "Not sent: this person is no longer in copy, or the request was cancelled." }).eq("id", row.id);
            continue;
          }
          payload = copy.payload;
          unsubscribeUrl = copy.stopUrl;
          extra = { unsubscribeLabel: copy.stopLabel, footer: copy.footer };
        }
        const options = { appUrl, kind: row.kind as "quote" | "announcement" | "system", unsubscribeUrl, canReply: Boolean(thread && env.quoteReplyTo), ...extra };
        // The quotes desk's morning summary has its own shape: five lists of links.
        const desk = deskEmailOf(row.payload);
        await sendMail({
          to: [row.to_email],
          subject: thread?.subject ?? (about && number ? withBookingNumber(row.subject, about, number) : row.subject),
          html: desk ? renderDeskDigestHtml(desk, appUrl) : renderNotificationHtml(payload, options),
          text: desk ? renderDeskDigestText(desk, appUrl) : renderNotificationText(payload, options),
          messageId: messageId(`outbox-${row.id}`, appUrl),
          ...(thread ? { references: [...(thread.reply_to ? [thread.reply_to] : []), threadMark(thread.mark, appUrl)], replyTo: env.quoteReplyTo } : {}),
        });
        left = true;
        out.sent++;
        // The email has left. Writing that down must not fail quietly: an unmarked
        // row is taken again in ten minutes and sent a second time.
        const sentAt = new Date().toISOString();
        let marked = false;
        for (let attempt = 0; attempt < 3 && !marked; attempt++) {
          if (attempt) await wait(200 * attempt);
          const { error: markError } = await supabase.from("hub_email_outbox").update({ status: "sent", sent_at: sentAt, last_error: null, claimed_at: null }).eq("id", row.id);
          marked = !markError;
        }
        if (!marked) console.error("flushOutbox: email", row.id, "was sent but could not be marked as sent");
      } catch (e) {
        // Only a failure to send counts as one. An email that left is never queued again from here.
        if (left) continue;
        const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
        await supabase
          .from("hub_email_outbox")
          .update({ last_error: message, claimed_at: null, ...(row.attempts >= MAX_TRIES ? { status: "failed" } : { status: "pending", not_before: retryAt(row.attempts) }) })
          .eq("id", row.id);
        out.failed++;
      }
    }
  } catch (e) {
    console.error("flushOutbox", e instanceof Error ? e.message : e);
  }
  return out;
}

/**
 * The shared mailboxes in QUOTE_STAFF_EMAILS hear about what advisors do on a
 * quote. Team accounts get the bell only, from the database (hub_quote_notify_staff).
 */
export async function queueStaffMailboxes(
  quote: { id: number; title: string; zoho_deal_number: string | null },
  title: string,
  body: string,
  /**
   * `once`: a name for something that happens one time per request ("new-request").
   * The same notice is then queued once per mailbox, however often this runs.
   * `details`: facts shown as a table under the message (the trip).
   */
  opts: { once?: string; details?: [string, string][] } = {},
): Promise<void> {
  const to = env.quoteStaffEmails;
  if (!to.length) return;
  try {
    const supabase = createServiceClient();
    const ref = quote.zoho_deal_number ?? `Request #${quote.id}`;
    const rows = to.map((email) => ({
        to_email: email,
        kind: "quote",
        subject: `${title} · ${ref}`.slice(0, 200),
        payload: { heading: title, body: body.slice(0, 600), href: `/admin/quotes/${quote.id}`, cta: "Open in Admin", quote: quote.title, ref, ...(opts.details?.length ? { details: opts.details } : {}) },
        ...(opts.once ? { dedupe_key: `quote:${quote.id}:${opts.once}:${email}` } : {}),
      }));
    if (!rows.length) return;
    const { error } = opts.once
      ? await supabase.from("hub_email_outbox").upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true })
      : await supabase.from("hub_email_outbox").insert(rows);
    if (error) console.error("queueStaffMailboxes", error.message);
  } catch (e) {
    console.error("queueStaffMailboxes", e instanceof Error ? e.message : e);
  }
}

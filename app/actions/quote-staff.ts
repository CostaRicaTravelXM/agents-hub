"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import type { Json } from "@/lib/database.types";
import { fail, permClient, uuid, type Result } from "@/lib/actions";
import { lookupAdvisor, lookupSummary, normalizeEmail, type AdvisorLookup } from "@/lib/hub/advisor-lookup";
import { queueLeadFor } from "@/lib/hub/crm-retry";
import { flushOutbox } from "@/lib/hub/email-outbox";
import { copyFilesOf } from "@/lib/hub/inbound";
import type { QuoteToSend } from "@/lib/hub/quote-draft";
import { quoteArgs } from "@/lib/hub/quote-hold";
import { requestSchema } from "@/lib/hub/quote-request";
import { afterQuoteChange } from "@/lib/hub/quote-sync";
import { MAX_COLLEAGUES, checkColleagueList } from "@/lib/hub/quote-colleagues";
import { TRIP_PURPOSES, defaultQuoteTitle } from "@/lib/hub/quote-stages";
import { createAdvisorAccount, findHubAccount } from "@/lib/hub/staff-account";
import { findAdvisor, zohoConfigured } from "@/lib/zoho/client";

/** Where the two lookups really go. The rules themselves are in lib/hub/advisor-lookup.ts. */
function lookupDeps() {
  return {
    findHubAccount,
    findInZoho: zohoConfigured()
      ? async (email: string) => {
          const res = await findAdvisor(email);
          return res.ok ? { ok: true as const, data: res.data ? { module: res.data.module, id: res.data.id, firstName: res.data.firstName, lastName: res.data.lastName, company: res.data.company } : null } : { ok: false as const };
        }
      : null,
  };
}

export type LookupAnswer = AdvisorLookup & { summary: string };

/** Admin → Quotes → New request for an advisor: who is this address? */
export async function lookupAdvisorForQuote(emailRaw: string): Promise<Result<LookupAnswer>> {
  try {
    await permClient("quotes", "update");
    const found = await lookupAdvisor(z.string().max(400).parse(emailRaw), lookupDeps());
    return { ok: true, data: { ...found, summary: lookupSummary(found) } };
  } catch (e) {
    return fail(e);
  }
}

const personSchema = z.object({
  first_name: z.string().trim().min(1, "Enter their first name").max(60),
  last_name: z.string().trim().min(1, "Enter their last name").max(60),
  company: z.string().trim().max(160).optional().default(""),
});

export type StaffQuoteInput = {
  email: string;
  first_name?: string;
  last_name?: string;
  company?: string;
  /** "Verify now" with what is known, or leave it for later. */
  verify: boolean;
  /** The trip, as the advisor's own form sends it (including client_key). */
  trip: Record<string, string>;
  /** The quote, with one to four itineraries, or null to add it later. */
  quote: QuoteToSend | null;
  /** Send the quote at this moment (ISO). The advisor is told now that we are working on it. */
  sendAt?: string | null;
  /** People in copy from the start (the agency owner, an assistant, a sales rep). Empty lines are ignored. */
  colleagues?: { email: string; name?: string }[];
  /** The email in "Emails to assign" this request is made from. */
  fromEmail?: number;
};

export type StaffQuoteResult =
  | { ok: true; quoteId: number; accountCreated: boolean; verified: boolean; crm: "queued" | "not_needed"; inCopy: string[]; notInCopy: { email: string; error: string }[] }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

function issues(e: z.ZodError) {
  const out: Record<string, string> = {};
  for (const i of e.issues) out[String(i.path[0] ?? "form")] ??= i.message;
  return out;
}

/**
 * Creates the request for the advisor, and their account first when they have
 * none. Everything typed is checked before anything is saved, so a mistake in
 * the trip never leaves an account behind. Pressed twice, it is still one
 * account and one request (the address, and the form's client key).
 */
export async function createQuoteForAdvisor(input: StaffQuoteInput): Promise<StaffQuoteResult> {
  try {
    const { supabase, viewer } = await permClient("quotes", "update");
    // Never the browser's word for who this is: looked up again here.
    const found = await lookupAdvisor(String(input.email ?? ""), lookupDeps());
    if (found.kind === "invalid" || found.kind === "staff" || found.kind === "disabled") return { ok: false, error: lookupSummary(found), fieldErrors: { email: lookupSummary(found) } };

    const trip = requestSchema.safeParse(input.trip ?? {});
    const person = found.kind === "hub" ? null : personSchema.safeParse(input);
    const sendAt = z.string().datetime({ offset: true }).nullish().parse(input.sendAt);
    let quote: Awaited<ReturnType<typeof quoteArgs>> | null = null;
    let quoteError: string | null = null;
    try {
      if (input.quote) quote = await quoteArgs(input.quote);
    } catch (e) {
      const said = fail(e);
      quoteError = said.ok ? null : said.error;
    }
    // People in copy are checked with everything else, before anything is saved.
    const copy = checkColleagueList((Array.isArray(input.colleagues) ? input.colleagues : []).slice(0, MAX_COLLEAGUES + 5).map((c) => ({ email: String(c?.email ?? "").slice(0, 400), name: String(c?.name ?? "").slice(0, 200) })), [found.email, ...(found.kind === "hub" ? [found.account.email] : [])]);
    const fieldErrors = {
      ...(copy.ok ? {} : { [`colleague_${copy.index}`]: copy.error }),
      ...(trip.success ? {} : issues(trip.error)),
      ...(person && !person.success ? issues(person.error) : {}),
      ...(quoteError ? { quote: quoteError } : {}),
    };
    if (!copy.ok || !trip.success || (person && !person.success) || quoteError) return { ok: false, error: "Some details are missing. They are marked below.", fieldErrors };

    let agentId: string;
    let accountCreated = false;
    if (found.kind === "hub") agentId = found.account.id;
    else {
      const made = await createAdvisorAccount({ email: found.email, firstName: person!.data!.first_name, lastName: person!.data!.last_name, company: person!.data!.company, zoho: found.kind === "zoho" ? found.person : null }, viewer.id);
      if (!made.ok) return { ok: false, error: made.error };
      agentId = made.userId;
      accountCreated = made.created;
    }

    const { client_key, ...v } = trip.data;
    if (v.purpose && !(TRIP_PURPOSES as readonly string[]).includes(v.purpose)) v.purpose = null;
    const title = v.title && v.title.length >= 3 ? v.title : defaultQuoteTitle({ destination: v.destination, start_date: v.start_date, end_date: v.end_date, adults: v.adults, children: v.children });
    const { data: row, error } = await supabase.rpc("hub_quote_create_held", {
      p_agent: agentId,
      p: { ...v, title },
      p_client_key: client_key,
      ...(quote ? { p_kind: quote.kind, p_args: quote.args as Json, ...(sendAt ? { p_send_at: sendAt } : {}) } : {}),
    });
    if (error || !row) {
      const message = error && /^P0001$/.test(error.code ?? "") ? error.message : "The request was not saved. Nothing was sent to the advisor: please try again.";
      return { ok: false, error: accountCreated ? `${message} Their Hub account was created, so trying again will not make a second one.` : message };
    }

    // Before anything is sent: the Hub's first email then answers the one the advisor wrote.
    const fromEmail = z.number().int().positive().nullish().parse(input.fromEmail);
    if (fromEmail) {
      const { error: mailError } = await supabase.rpc("hub_inbound_start_request", { p_email: fromEmail, p_quote: row.id });
      // The request stands either way; the email then stays in the list or with whoever took it.
      if (mailError) console.error("hub_inbound_start_request", mailError.message);
    }

    // Each person in copy gets their own first email, with a link that only reads the request.
    // One that the database refuses (a second address of the advisor) never undoes the request.
    const inCopy: string[] = [];
    const notInCopy: { email: string; error: string }[] = [];
    for (const person of copy.people) {
      const { error: copyError } = await supabase.rpc("hub_quote_colleague_add", { p_quote: row.id, p_email: person.email, ...(person.name ? { p_name: person.name } : {}) });
      if (!copyError) inCopy.push(person.email);
      // Pressed twice: they are in copy from the first press.
      else if (/already in copy/.test(copyError.message)) inCopy.push(person.email);
      else notInCopy.push({ email: person.email, error: copyError.code === "P0001" ? copyError.message : "They could not be added. Add them on the request page." });
    }

    let verified = found.kind === "hub" && found.account.verified;
    if (input.verify && !verified) {
      const { error: verifyError } = await supabase.rpc("hub_staff_verify_agent", { p_user: agentId });
      verified = !verifyError;
    }

    // The sign-up goes to Zoho the way any sign-up does. It is put in the queue
    // now, so it is never lost; the send itself runs after this answer.
    const lead = accountCreated ? await queueLeadFor(agentId) : null;
    after(async () => {
      if (lead) await lead.send();
      await afterQuoteChange(row.id);
      if (fromEmail) await copyFilesOf(fromEmail);
    });
    revalidatePath("/admin/quotes");
    revalidatePath("/admin/quotes/emails");
    return { ok: true, quoteId: row.id, accountCreated, verified, crm: lead?.queued ? "queued" : "not_needed", inCopy, notInCopy };
  } catch (e) {
    return fail(e);
  }
}

const quoteId = z.coerce.number().int().positive();

/** "Send the email again": the old link stops working, the new email carries a new one. */
export async function resendQuoteLink(id: number): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const quote = quoteId.parse(id);
    const { error } = await supabase.rpc("hub_quote_resend_access", { p_quote: quote });
    if (error) throw error;
    after(() => flushOutbox({ kind: "quote" }));
    revalidatePath(`/admin/quotes/${quote}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** "Switch the link off": the button in the email stops opening the quote. */
export async function revokeQuoteLink(id: number): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const quote = quoteId.parse(id);
    const { error } = await supabase.rpc("hub_quote_revoke_access", { p_quote: quote });
    if (error) throw error;
    revalidatePath(`/admin/quotes/${quote}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** "Verify now": the team vouches for the advisor with the details it already has. */
export async function verifyAdvisorNow(userId: string): Promise<Result> {
  try {
    const { supabase } = await permClient("agents", "create");
    const id = uuid.parse(userId);
    const { error } = await supabase.rpc("hub_staff_verify_agent", { p_user: id });
    if (error) throw error;
    revalidatePath(`/admin/agents/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** A second address for an advisor: the team finds the account by either one. Hub emails keep going to the main address. */
export async function addAdvisorEmail(userId: string, emailRaw: string): Promise<Result> {
  try {
    const { supabase } = await permClient("agents", "create");
    const id = uuid.parse(userId);
    const email = normalizeEmail(String(emailRaw ?? ""));
    if (!email) return { ok: false, error: "That does not look like an email address. Check it and try again." };
    const { error } = await supabase.rpc("hub_profile_email_add", { p_user: id, p_email: email });
    if (error) throw error;
    revalidatePath(`/admin/agents/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function removeAdvisorEmail(userId: string, emailId: number): Promise<Result> {
  try {
    const { supabase } = await permClient("agents", "create");
    const { error } = await supabase.rpc("hub_profile_email_remove", { p_id: z.coerce.number().int().positive().parse(emailId) });
    if (error) throw error;
    revalidatePath(`/admin/agents/${uuid.parse(userId)}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

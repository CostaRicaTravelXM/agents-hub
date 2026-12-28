"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { can, getViewer, isStaff } from "@/lib/auth";
import { fail, type Result } from "@/lib/actions";
import { queueStaffMailboxes } from "@/lib/hub/email-outbox";
import { holdQuoteAction, quoteArgs } from "@/lib/hub/quote-hold";
import { afterQuoteChange } from "@/lib/hub/quote-sync";
import { ISO_DATE, requestSchema, type ProposalInput, tripMobileSchema } from "@/lib/hub/quote-request";
import { QUOTE_STATUSES, TRIP_PURPOSES, defaultQuoteTitle, quoteRequestDetails } from "@/lib/hub/quote-stages";
import type { FormState } from "@/app/actions/auth";

function fieldErrors(e: z.ZodError) {
  const out: Record<string, string> = {};
  for (const i of e.issues) out[String(i.path[0])] ??= i.message;
  return out;
}

/** "Request a quote". Stored first; Zoho and the emails follow once the response is on its way. */
export async function createQuote(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login?next=/quotes/new");
  if (!viewer.profileCompleted && !isStaff(viewer.profile)) redirect("/profile/complete?next=/quotes/new");

  const parsed = requestSchema.safeParse(Object.fromEntries([...formData].filter(([, v]) => typeof v === "string")));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error), error: "Some details are missing. They are marked below." };
  const { client_key, ...v } = parsed.data;
  if (v.purpose && !(TRIP_PURPOSES as readonly string[]).includes(v.purpose)) v.purpose = null;
  const title = v.title && v.title.length >= 3 ? v.title : defaultQuoteTitle({ destination: v.destination, start_date: v.start_date, end_date: v.end_date, adults: v.adults, children: v.children });

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_hub_quote", { p: { ...v, title }, p_client_key: client_key });
  if (error || !data) {
    if (error?.code === "42501") redirect("/profile/complete?next=/quotes/new");
    // P0001: the database said why in plain words (the daily limit).
    return { error: error?.code === "P0001" ? error.message : "Your request was not sent. Nothing was lost: please try again." };
  }
  after(async () => {
    // "once": the same form sent twice (a double click, a retry) is one request and one email to the team.
    await queueStaffMailboxes(data, "New quote request", `${viewer.profile.full_name || viewer.email} asked for a quote: ${data.title}.`, { once: "new-request", details: quoteRequestDetails(data) });
    await afterQuoteChange(data.id);
  });
  revalidatePath("/quotes");
  redirect(`/quotes/${data.id}?sent=1`);
}

const idSchema = z.coerce.number().int().positive();

function refreshQuote(id: number) {
  revalidatePath(`/quotes/${id}`);
  revalidatePath(`/admin/quotes/${id}`);
  revalidatePath("/quotes");
  revalidatePath("/admin/quotes");
}

/** A message in the thread. The advisor's arrives at once; the team's waits its few minutes to undo, or until `sendAt`. */
export async function postQuoteMessage(quoteId: number, body: string, sendAt?: string | null): Promise<Result> {
  try {
    const viewer = await getViewer();
    if (!viewer) return { ok: false, error: "Sign in again to send your message." };
    const id = idSchema.parse(quoteId);
    const text = z.string().trim().min(1, "Write a message first").max(4000, "Keep the message under 4,000 characters").parse(body);
    const supabase = await createClient();
    if (isStaff(viewer.profile) && can(viewer, "quotes", "update")) {
      const { data: own } = await supabase.from("hub_quote_requests").select("id").eq("id", id).eq("agent_id", viewer.id).maybeSingle();
      // On their own request a team member writes as the advisor, below.
      if (!own) return await holdQuoteAction(supabase, id, "message", { body: text }, sendAt);
    }
    const { data: message, error } = await supabase.rpc("hub_quote_post_message", { p_quote: id, p_body: text });
    if (error) throw error;
    after(async () => {
      if (!message.from_staff) {
        const { data: q } = await supabase.from("hub_quote_requests").select("*").eq("id", id).maybeSingle();
        // The trip goes with every email to the team, so nobody has to open the Hub to know which request it is.
        if (q) await queueStaffMailboxes(q, "New message on a quote", text, { details: quoteRequestDetails(q) });
      }
      await afterQuoteChange(id);
    });
    refreshQuote(id);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** The advisor asks for changes. Accepting and cancelling are in quote-life.ts. */
export async function requestQuoteChanges(quoteId: number, message?: string): Promise<Result> {
  try {
    const viewer = await getViewer();
    if (!viewer) return { ok: false, error: "Sign in again to continue." };
    const id = idSchema.parse(quoteId);
    const text = z.string().trim().max(4000).optional().parse(message);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("hub_quote_advisor_action", { p_quote: id, p_action: "request_changes", ...(text ? { p_message: text } : {}) });
    if (error) throw error;
    after(async () => {
      await queueStaffMailboxes(data, "Changes requested", text || data.title, { details: quoteRequestDetails(data) });
      await afterQuoteChange(id);
    });
    refreshQuote(id);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

async function staff() {
  const viewer = await getViewer();
  if (!viewer || !isStaff(viewer.profile) || !can(viewer, "quotes", "update")) throw new Error("Your role does not allow this.");
  return createClient();
}

export async function setQuoteStatus(quoteId: number, status: string): Promise<Result> {
  try {
    const supabase = await staff();
    const id = idSchema.parse(quoteId);
    const next = z.enum(QUOTE_STATUSES).parse(status);
    return await holdQuoteAction(supabase, id, "status", { status: next });
  } catch (e) {
    return fail(e);
  }
}

/** Sends the quote, as a link (Travefy) or an uploaded PDF, and moves the request to Quote ready. */
export async function sendQuoteProposal(quoteId: number, input: ProposalInput, sendAt?: string | null): Promise<Result> {
  try {
    const supabase = await staff();
    const id = idSchema.parse(quoteId);
    const { kind, args } = await quoteArgs({ kind: "proposal", input });
    return await holdQuoteAction(supabase, id, kind, args, sendAt);
  } catch (e) {
    return fail(e);
  }
}

/**
 * Renews the quote: a new valid-until date on the latest version, without
 * sending a new one. The advisor is told, and can accept again if it had expired.
 */
export async function setQuoteValidUntil(quoteId: number, validUntil: string): Promise<Result> {
  try {
    const supabase = await staff();
    const id = idSchema.parse(quoteId);
    const date = z.string().trim().regex(ISO_DATE, "Choose a date").parse(validUntil);
    return await holdQuoteAction(supabase, id, "valid_until", { valid_until: date });
  } catch (e) {
    return fail(e);
  }
}

/** "Try again" for a request Zoho CRM does not have yet, a stage it refused, or a Booking it could not find. */
export async function retryQuoteCrm(quoteId: number): Promise<Result> {
  try {
    const supabase = await staff();
    const id = idSchema.parse(quoteId);
    const { error } = await supabase.rpc("hub_quote_retry_crm", { p_quote: id });
    if (error) throw error;
    after(() => afterQuoteChange(id));
    refreshQuote(id);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** The traveler's mobile while they are in Costa Rica: the advisor's own request, or any for the team. Empty takes it away. */
export async function saveTripMobile(quoteId: number, mobile: string): Promise<Result> {
  try {
    if (!(await getViewer())) return { ok: false, error: "Sign in again to continue." };
    const id = z.number().int().positive().parse(quoteId);
    const parsed = tripMobileSchema.safeParse(mobile);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
    const supabase = await createClient();
    const { error } = await supabase.rpc("hub_quote_set_trip_mobile", { p_quote: id, p_mobile: parsed.data ?? "" });
    if (error) throw error;
    after(() => afterQuoteChange(id));
    revalidatePath(`/quotes/${id}`);
    revalidatePath(`/admin/quotes/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

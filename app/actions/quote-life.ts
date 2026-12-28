"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { can, getViewer, isStaff } from "@/lib/auth";
import { fail, permClient, type Result } from "@/lib/actions";
import { queueStaffMailboxes } from "@/lib/hub/email-outbox";
import { afterSchema, type AfterInput } from "@/lib/hub/quote-after";
import { ADVISOR_CLOSE_REASONS, advisorCloseSchema, staffCloseSchema, type StaffCloseInput } from "@/lib/hub/quote-closing";
import { holdQuoteAction, quoteArgs } from "@/lib/hub/quote-hold";
import { optionSummary, type OptionsInput } from "@/lib/hub/quote-options";
import { quoteRequestDetails } from "@/lib/hub/quote-stages";
import { afterQuoteChange } from "@/lib/hub/quote-sync";
import { hubToday } from "@/lib/hub/today";

/**
 * The life of a quote beyond "one file, one total": a version with options,
 * accepting one of them, what the team records after acceptance, and closing
 * and reopening a request. The rules are in the database functions; these
 * check the form first so mistakes come back in plain words.
 */

const idSchema = z.coerce.number().int().positive();

function refresh(id: number) {
  revalidatePath(`/quotes/${id}`);
  revalidatePath(`/admin/quotes/${id}`);
  revalidatePath("/quotes");
  revalidatePath("/admin/quotes");
}

/** Sends a version with 2 to 4 options. One option is the plain quote (sendQuoteProposal). */
export async function sendQuoteOptions(quoteId: number, input: OptionsInput, sendAt?: string | null): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const id = idSchema.parse(quoteId);
    const { kind, args } = await quoteArgs({ kind: "options", input });
    return await holdQuoteAction(supabase, id, kind, args, sendAt);
  } catch (e) {
    return fail(e);
  }
}

/**
 * The advisor accepts the quote in front of them: `proposalId` is the version
 * they were looking at (a newer one sent in the meantime is never accepted by
 * accident), `optionId` the option they chose when the version has options.
 */
export async function acceptQuote(quoteId: number, proposalId: number, optionId?: number | null): Promise<Result> {
  try {
    const viewer = await getViewer();
    if (!viewer) return { ok: false, error: "Sign in again to continue." };
    const id = idSchema.parse(quoteId);
    const proposal = idSchema.parse(proposalId);
    const option = optionId ? idSchema.parse(optionId) : null;
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("hub_quote_accept", { p_quote: id, p_proposal: proposal, ...(option ? { p_option: option } : {}) });
    if (error) throw error;
    const { data: chosen } = option ? await supabase.from("hub_quote_proposal_options").select("name, total_price").eq("id", option).maybeSingle() : { data: null };
    after(async () => {
      await queueStaffMailboxes(data, "Quote accepted", chosen ? `Option chosen: ${optionSummary(chosen)}.` : data.title, {
        // Accepted again after the quote went back is news again; a double click is not.
        once: `accepted-${proposal}-${data.status_changed_at}`,
        details: [...(chosen ? ([["Option chosen", optionSummary(chosen)]] as [string, string][]) : []), ...quoteRequestDetails(data)],
      });
      await afterQuoteChange(id);
    });
    refresh(id);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Deposit, balance, booking number and a note on an accepted request. Every field may be empty. */
export async function saveQuoteAfter(quoteId: number, input: AfterInput): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const id = idSchema.parse(quoteId);
    const v = afterSchema(hubToday()).parse(input);
    return await holdQuoteAction(supabase, id, "after", { details: v });
  } catch (e) {
    return fail(e);
  }
}

/** The team closes a request: not now (with a follow-up date), lost (with a reason), or the booking was cancelled. */
export async function closeQuoteAsStaff(quoteId: number, input: StaffCloseInput): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const id = idSchema.parse(quoteId);
    const v = staffCloseSchema.parse(input);
    return await holdQuoteAction(supabase, id, "close", { kind: v.kind, reason: v.kind !== "not_now" ? v.reason : null, note: v.note, follow_up: v.kind === "not_now" ? v.follow_up : null, tell: v.tell });
  } catch (e) {
    return fail(e);
  }
}

/** The advisor closes their own request, saying why. The team is told. */
export async function closeQuoteAsAdvisor(quoteId: number, input: { reason: string; note?: string }): Promise<Result> {
  try {
    const viewer = await getViewer();
    if (!viewer) return { ok: false, error: "Sign in again to continue." };
    const id = idSchema.parse(quoteId);
    const v = advisorCloseSchema.parse(input);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("hub_quote_advisor_close", { p_quote: id, p_reason: v.reason, ...(v.note ? { p_note: v.note } : {}) });
    if (error) throw error;
    const why = ADVISOR_CLOSE_REASONS.find((r) => r.key === v.reason)?.label ?? "Other";
    after(async () => {
      await queueStaffMailboxes(data, "Request cancelled", v.note || `The advisor closed this request: ${why}.`, { once: `advisor-closed-${data.closed_at}`, details: [["Reason", why], ...quoteRequestDetails(data)] });
      await afterQuoteChange(id);
    });
    refresh(id);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** "Ask again for new dates" (the advisor) or "Reopen" (the team): a closed request goes back to work. */
export async function reopenQuote(quoteId: number, message?: string): Promise<Result> {
  try {
    const viewer = await getViewer();
    if (!viewer) return { ok: false, error: "Sign in again to continue." };
    const id = idSchema.parse(quoteId);
    const text = z.string().trim().max(4000, "Keep the message under 4,000 characters").optional().parse(message);
    const supabase = await createClient();
    if (isStaff(viewer.profile) && can(viewer, "quotes", "update")) {
      const { data: own } = await supabase.from("hub_quote_requests").select("id").eq("id", id).eq("agent_id", viewer.id).maybeSingle();
      if (!own) return await holdQuoteAction(supabase, id, "reopen", { message: text });
    }
    const { data, error } = await supabase.rpc("hub_quote_reopen", { p_quote: id, ...(text ? { p_message: text } : {}) });
    if (error) throw error;
    const byAdvisor = data.agent_id === viewer.id;
    after(async () => {
      if (byAdvisor) await queueStaffMailboxes(data, "Request reopened", text || `${viewer.profile.full_name || viewer.email} asked again: ${data.title}.`, { once: `reopened-${data.status_changed_at}`, details: quoteRequestDetails(data) });
      await afterQuoteChange(id);
    });
    refresh(id);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

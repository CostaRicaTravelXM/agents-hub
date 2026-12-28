"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { fail, permClient, type Result } from "@/lib/actions";
import { mailConfigured } from "@/lib/mail";
import { env } from "@/lib/env";
import { quoteRef } from "@/lib/hub/quotes";
import { readPayload, renderNotificationHtml } from "@/lib/hub/email-templates";
import type { Held } from "@/lib/hub/quote-held";
import { releaseDueQuotes } from "@/lib/hub/quote-hold";
import { quoteAccessOf } from "@/lib/hub/quote-link";
import { LINK_NOTE } from "@/lib/hub/quote-link-token";
import { afterQuoteChange } from "@/lib/hub/quote-sync";
import { sendDigestTest } from "@/lib/hub/quote-desk-run";

/** The quotes desk in Admin: who owns a request, the team's private notes, and the morning email. */

const id = z.coerce.number().int().positive();

function refresh(quoteId: number) {
  revalidatePath(`/admin/quotes/${quoteId}`);
  revalidatePath("/admin/quotes");
}

/** "Take it" (your own id), give it to a colleague, or nobody (null). The database checks the role and records the change. */
export async function setQuoteOwner(quoteId: number, ownerId: string | null): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const quote = id.parse(quoteId);
    const owner = ownerId === null ? null : z.string().uuid().parse(ownerId);
    const { error } = await supabase.rpc("hub_quote_set_owner", { p_quote: quote, p_owner: owner });
    if (error) throw error;
    refresh(quote);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Starts "Quoting" or changes its note (on), or puts the request back in Request (off). Only the team sees it: nothing is sent to the advisor or to Zoho. */
export async function setQuoting(quoteId: number, on: boolean, note = ""): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const quote = id.parse(quoteId);
    const text = z.string().trim().max(300, "Keep the note under 300 characters").parse(note);
    const { error } = await supabase.rpc("hub_quote_set_working", { p_quote: quote, p_on: z.boolean().parse(on), p_note: text });
    if (error) throw error;
    refresh(quote);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** A private note of the team. Nothing is sent to anyone: no bell, no email, no Zoho. */
export async function addQuoteStaffNote(quoteId: number, body: string): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const quote = id.parse(quoteId);
    const text = z.string().trim().min(1, "Write the note first").max(4000, "Keep the note under 4,000 characters").parse(body);
    const { error } = await supabase.rpc("hub_quote_staff_note_add", { p_quote: quote, p_body: text });
    if (error) throw error;
    revalidatePath(`/admin/quotes/${quote}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteQuoteStaffNote(quoteId: number, noteId: number): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const quote = id.parse(quoteId);
    const { error } = await supabase.rpc("hub_quote_staff_note_delete", { p_id: id.parse(noteId) });
    if (error) throw error;
    revalidatePath(`/admin/quotes/${quote}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Takes back something that has not left yet. Its content comes back, so the form can be filled in again. */
export async function undoHeld(quoteId: number, heldId: number): Promise<Result<Pick<Held, "kind" | "args">>> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const { data, error } = await supabase.rpc("hub_quote_undo", { p_held: id.parse(heldId) });
    if (error) throw error;
    refresh(id.parse(quoteId));
    return { ok: true, data: { kind: data.kind, args: data.args } };
  } catch (e) {
    return fail(e);
  }
}

/** "Send now": everything waiting its few minutes on a request, or one thing planned for later (`heldId`). */
export async function sendHeldNow(quoteId: number, heldId?: number): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const quote = id.parse(quoteId);
    const { error } = await supabase.rpc("hub_quote_send_now", { p_quote: quote, ...(heldId ? { p_held: id.parse(heldId) } : {}) });
    if (error) throw error;
    after(() => afterQuoteChange(quote));
    refresh(quote);
    revalidatePath(`/quotes/${quote}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** The countdown on the request page reached zero: let it leave now rather than at the next run of the cron. */
export async function releaseHeld(quoteId: number): Promise<Result> {
  try {
    await permClient("quotes", "update");
    await releaseDueQuotes();
    refresh(id.parse(quoteId));
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** The email the advisor will get for what is waiting, exactly as it will look. `scheduled`: with what is planned for later too. */
export async function previewHeldEmail(quoteId: number, scheduled = false): Promise<Result<{ subject: string; html: string } | null>> {
  try {
    const { supabase } = await permClient("quotes", "read");
    const { data, error } = await supabase.rpc("hub_quote_preview", { p_quote: id.parse(quoteId), p_scheduled: Boolean(scheduled) });
    if (error) throw error;
    const { email, problem } = (data ?? {}) as { email?: { subject: string; payload: unknown } | null; problem?: string | null };
    if (problem) return { ok: false, error: problem };
    if (!email) return { ok: true, data: null };
    const payload = readPayload(email.payload);
    if (quoteAccessOf(email.payload)) payload.body = [payload.body, LINK_NOTE].filter(Boolean).join("\n\n");
    // Every email of a request has the request's own subject (lib/hub/email-outbox.ts).
    const { data: q } = await supabase.from("hub_quote_requests").select("id, title, zoho_deal_number, email_subject").eq("id", id.parse(quoteId)).single().throwOnError();
    return { ok: true, data: { subject: q.email_subject ?? `${quoteRef(q)} · ${q.title}`.slice(0, 200), html: renderNotificationHtml(payload, { appUrl: env.appUrl, kind: "quote" }) } };
  } catch (e) {
    return fail(e);
  }
}

/** How long what the team sends can be undone, in minutes. 0 switches the wait off. */
export async function saveHoldMinutes(minutes: number): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const { error } = await supabase.rpc("hub_quote_desk_save_hold", { p_minutes: z.coerce.number().int().min(0).max(15).parse(minutes) });
    if (error) throw error;
    revalidatePath("/admin/quotes/daily-email");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** The switch and the hour of the morning email. */
export async function saveDigestSettings(enabled: boolean, hour: number): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const h = z.coerce.number().int().min(0).max(23).parse(hour);
    const { error } = await supabase.rpc("hub_quote_desk_save_settings", { p_enabled: Boolean(enabled), p_hour: h });
    if (error) throw error;
    revalidatePath("/admin/quotes/daily-email");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** "Send it now to me": today's lists to the signed-in team member only. The mailboxes get nothing. */
export async function sendDigestTestToMe(): Promise<Result<{ email: string; total: number }>> {
  try {
    const { viewer } = await permClient("quotes", "update");
    if (!mailConfigured()) return { ok: false, error: "Email is not set up on this site, so nothing can be sent." };
    const out = await sendDigestTest(viewer.email, viewer.id);
    if (!out.sent) return { ok: false, error: "The test email is in the queue but did not leave yet. It is tried again within ten minutes." };
    return { ok: true, data: { email: viewer.email, total: out.total } };
  } catch (e) {
    return fail(e);
  }
}

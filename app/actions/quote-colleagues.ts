"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/auth";
import { fail, type Result } from "@/lib/actions";
import { normalizeEmail } from "@/lib/hub/advisor-lookup";
import { flushOutbox } from "@/lib/hub/email-outbox";
import { COLLEAGUE_NAME_MAX } from "@/lib/hub/quote-colleagues";

const id = z.coerce.number().int().positive();

function refresh(quoteId: number) {
  revalidatePath(`/quotes/${quoteId}`);
  revalidatePath(`/admin/quotes/${quoteId}`);
}

/**
 * "Keep a colleague in the loop" (the advisor) and "People in copy" (the team).
 * The database decides who may do it and refuses, in plain words, the advisor's
 * own address, a repeat, a sixth person, someone who asked to be left out, and
 * an advisor who adds more than 15 people in an hour.
 */
export async function addQuoteColleague(quoteId: number, emailRaw: string, nameRaw?: string): Promise<Result> {
  try {
    const viewer = await getViewer();
    if (!viewer) return { ok: false, error: "Sign in again to continue." };
    const quote = id.parse(quoteId);
    const email = normalizeEmail(String(emailRaw ?? "").slice(0, 400));
    if (!email) return { ok: false, error: "That does not look like an email address. Check it and try again." };
    const name = String(nameRaw ?? "").trim();
    if (name.length > COLLEAGUE_NAME_MAX) return { ok: false, error: `Keep the name under ${COLLEAGUE_NAME_MAX} characters.` };
    const supabase = await createClient();
    const { error } = await supabase.rpc("hub_quote_colleague_add", { p_quote: quote, p_email: email, ...(name ? { p_name: name } : {}) });
    if (error) throw error;
    after(() => flushOutbox({ kind: "quote" }));
    refresh(quote);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Takes someone out of copy. Their link stops working at once. */
export async function removeQuoteColleague(quoteId: number, colleagueId: number): Promise<Result> {
  try {
    const viewer = await getViewer();
    if (!viewer) return { ok: false, error: "Sign in again to continue." };
    const quote = id.parse(quoteId);
    const supabase = await createClient();
    const { error } = await supabase.rpc("hub_quote_colleague_remove", { p_id: id.parse(colleagueId) });
    if (error) throw error;
    refresh(quote);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/**
 * "Stop sending me emails about this quote", pressed by the person in copy on
 * the page their email links to. No sign-in: the token in the link is the proof.
 */
export async function stopQuoteEmails(_prev: { done: boolean } | undefined, formData: FormData): Promise<{ done: boolean }> {
  const token = z.string().uuid().safeParse(formData.get("t"));
  if (!token.success) return { done: false };
  const { data, error } = await createServiceClient().rpc("hub_quote_colleague_stop", { p_token: token.data });
  return { done: !error && data === true };
}

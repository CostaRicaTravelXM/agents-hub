"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { allow, clientIp } from "@/lib/hub/limits";
import { env } from "@/lib/env";
import { mailConfigured, sendMail } from "@/lib/mail";
import { normalizeEmail } from "@/lib/hub/advisor-lookup";
import { flushOutbox } from "@/lib/hub/email-outbox";
import { renderNotificationHtml, renderNotificationText } from "@/lib/hub/email-templates";
import { currentLink, readLinkToken } from "@/lib/hub/quote-link";
import { CODE_MINUTES, LINK_COOKIE, LINK_COOKIE_OLD, cleanCode, hashCode, maskEmail, newCode } from "@/lib/hub/quote-link-token";
import { queueStaffMailboxes } from "@/lib/hub/email-outbox";
import { afterQuoteChange } from "@/lib/hub/quote-sync";
import { quoteRequestDetails } from "@/lib/hub/quote-stages";
import { optionSummary } from "@/lib/hub/quote-options";
import { revalidatePath } from "next/cache";
import type { FormState } from "@/app/actions/auth";

/**
 * The page a visitor reaches from the button in a quote email (/quote-link).
 * Reading needs only the link. Anything that changes something first asks for a
 * 6-digit code sent to the advisor's own address; with it the visitor is signed
 * in like after any sign-in email, and carries on as that advisor.
 */

export type LinkResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string; expired?: boolean };

const GONE = "This link no longer works. Ask for a new one below.";
const COPY_ONLY = "You are in copy on this quote, so this page is to read. Only the advisor can answer here.";

async function advisorOf(userId: string) {
  const { data } = await createServiceClient().from("profiles").select("email, role").eq("id", userId).maybeSingle();
  return data && data.role === "agent" ? data : null;
}

/** Sends the code to the advisor's own address. The visitor only ever sees that address masked. */
export async function requestLinkCode(): Promise<LinkResult<{ sentTo: string }>> {
  try {
    const link = await currentLink();
    if (!link || link.state !== "ok") return { ok: false, error: GONE, expired: true };
    // A person in copy reads. The code, and everything behind it, is the advisor's alone.
    if (link.colleagueId) return { ok: false, error: COPY_ONLY };
    const advisor = await advisorOf(link.userId);
    if (!advisor) return { ok: false, error: GONE, expired: true };
    // Five codes per link and twenty per connection in 15 minutes: enough for a slow inbox, no use for flooding one.
    if (!(await allow("quote-link-code", String(link.tokenId), 5, 15 * 60)) || !(await allow("quote-link-code-ip", await clientIp(), 20, 15 * 60))) {
      return { ok: false, error: "We already sent several codes. Wait a few minutes, then ask again." };
    }
    if (!mailConfigured()) return { ok: false, error: "We could not send the code just now. Please try again in a few minutes." };
    const code = newCode();
    const supabase = createServiceClient();
    const { error } = await supabase.rpc("hub_quote_access_code_new", { p_token: link.tokenId, p_hash: hashCode(link.tokenId, code) });
    if (error) throw error;
    const appUrl = env.appUrl.replace(/\/+$/, "");
    const mail = {
      heading: `Your code is ${code}`,
      body: `Type this code on the TravelXM page where you were asked for it. It works for ${CODE_MINUTES} minutes.\n\nIf you did not ask for it, you can ignore this email. Nobody can open your account without the code.`,
    };
    const options = { appUrl, kind: "system" as const };
    // Sent now and not kept in the queue: the code is written nowhere but in this email.
    await sendMail({ to: [advisor.email], subject: `${code} is your TravelXM code`, html: renderNotificationHtml(mail, options), text: renderNotificationText(mail, options) });
    return { ok: true, data: { sentTo: maskEmail(advisor.email) } };
  } catch (e) {
    console.error("requestLinkCode", e instanceof Error ? e.message : e);
    return { ok: false, error: "We could not send the code just now. Please try again in a few minutes." };
  }
}

/** What the visitor was doing when they were asked for the code. It is done right after it, in the same step. */
export type LinkStep = { kind: "open" } | { kind: "reply"; body: string } | { kind: "accept"; proposal: number; option?: number; label?: string } | { kind: "request_changes"; message: string };

const stepSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("open") }),
  z.object({ kind: z.literal("reply"), body: z.string().trim().min(1).max(4000) }),
  // The version the visitor was looking at, and the option they chose when the quote has options: both go through the code step.
  z.object({ kind: z.literal("accept"), proposal: z.number().int().positive(), option: z.number().int().positive().optional(), label: z.string().max(200).optional() }),
  z.object({ kind: z.literal("request_changes"), message: z.string().trim().min(1).max(4000) }),
]);

const STEP_TITLE = { accept: "Quote accepted", request_changes: "Changes requested" } as const;

/**
 * Checks the code. When it is right the visitor is signed in as the advisor
 * (the same one-time token Supabase puts in a sign-in email, used here on the
 * server), what they were doing is done at once, so a typed reply is never
 * lost, and they land on the request inside the Hub.
 */
export async function confirmLinkCode(codeRaw: string, stepRaw: LinkStep): Promise<LinkResult> {
  let quoteId: number;
  let done = true;
  try {
    const step = stepSchema.parse(stepRaw);
    const link = await currentLink();
    if (!link || link.state !== "ok") return { ok: false, error: GONE, expired: true };
    if (link.colleagueId) return { ok: false, error: COPY_ONLY };
    const code = cleanCode(codeRaw);
    if (!code) return { ok: false, error: "Type the 6 digits from the email." };
    if (!(await allow("quote-link-verify-ip", await clientIp(), 30, 15 * 60))) return { ok: false, error: "Too many tries. Wait a few minutes, then ask for a new code." };
    const service = createServiceClient();
    const { data: verdict, error } = await service.rpc("hub_quote_access_code_check", { p_token: link.tokenId, p_hash: hashCode(link.tokenId, code) });
    if (error) throw error;
    if (verdict === "locked") return { ok: false, error: "That code was typed wrong too many times. Ask for a new code." };
    if (verdict === "expired") return { ok: false, error: "That code has expired. Ask for a new code." };
    if (verdict !== "ok") return { ok: false, error: "That code is not right. Check the email and type it again." };

    const advisor = await advisorOf(link.userId);
    if (!advisor) return { ok: false, error: GONE, expired: true };
    // The code went to this address and came back: the address is proven. An
    // account that never confirmed its email is never asked to do it again here.
    await service.auth.admin.updateUserById(link.userId, { email_confirm: true });
    const { data: made, error: linkError } = await service.auth.admin.generateLink({ type: "magiclink", email: advisor.email });
    const tokenHash = made?.properties?.hashed_token;
    if (linkError || !tokenHash) throw linkError ?? new Error("no sign-in token");
    const supabase = await createClient();
    const kind = made.properties.verification_type === "signup" ? "signup" : "email";
    const { data: session, error: signInError } = await supabase.auth.verifyOtp({ type: kind, token_hash: tokenHash });
    if (signInError || session.user?.id !== link.userId) throw signInError ?? new Error("signed in as someone else");
    // The link has done its job in this browser.
    (await cookies()).delete({ name: LINK_COOKIE, path: "/quote-link" });
    quoteId = link.quoteId;

    // Now signed in: the step they were on is done as them, by the same database rules as inside the Hub.
    if (step.kind === "reply") {
      const { error: sendError } = await supabase.rpc("hub_quote_post_message", { p_quote: quoteId, p_body: step.body });
      done = !sendError;
      if (done) {
        const { data: q } = await service.from("hub_quote_requests").select("*").eq("id", quoteId).maybeSingle();
        after(async () => {
          if (q) await queueStaffMailboxes(q, "New message on a quote", step.body, { details: quoteRequestDetails(q) });
          await afterQuoteChange(quoteId);
        });
      }
    } else if (step.kind === "accept" || step.kind === "request_changes") {
      const text = step.kind === "request_changes" ? step.message : null;
      const { data: q, error: actError } =
        step.kind === "accept"
          ? await supabase.rpc("hub_quote_accept", { p_quote: quoteId, p_proposal: step.proposal, ...(step.option ? { p_option: step.option } : {}) })
          : await supabase.rpc("hub_quote_advisor_action", { p_quote: quoteId, p_action: step.kind, ...(text ? { p_message: text } : {}) });
      // The option is read back from the database, never taken from the page.
      const { data: chosen } = !actError && q?.accepted_option_id ? await service.from("hub_quote_proposal_options").select("name, total_price").eq("id", q.accepted_option_id).maybeSingle() : { data: null };
      done = !actError && Boolean(q);
      if (done) {
        after(async () => {
          await queueStaffMailboxes(q!, STEP_TITLE[step.kind], text || (chosen ? `Option chosen: ${optionSummary(chosen)}.` : q!.title), {
            // The same name as on the page inside the Hub (acceptQuote), so one acceptance is one notice.
            ...(step.kind === "accept" ? { once: `accepted-${step.proposal}-${q!.status_changed_at}` } : {}),
            details: [...(chosen ? ([["Option chosen", optionSummary(chosen)]] as [string, string][]) : []), ...quoteRequestDetails(q!)],
          });
          await afterQuoteChange(quoteId);
        });
      }
    }
    revalidatePath(`/quotes/${quoteId}`);
    revalidatePath(`/admin/quotes/${quoteId}`);
  } catch (e) {
    console.error("confirmLinkCode", e instanceof Error ? e.message : e);
    return { ok: false, error: "We could not confirm the code just now. Please try again." };
  }
  // "retry": signed in, but the step itself did not go through; the request page says so and keeps the typed text.
  redirect(`/quotes/${quoteId}?${done ? "confirmed=1" : "retry=1"}`);
}

/**
 * "Send me a new link". The answer is the same whether or not the address has
 * a quote, so the page never tells a stranger which addresses TravelXM knows.
 * The new link goes to the account's main address only.
 */
export async function requestFreshLink(_prev: FormState, formData: FormData): Promise<FormState> {
  const typed = z.string().max(400).safeParse(formData.get("email"));
  const email = typed.success ? normalizeEmail(typed.data) : null;
  if (!email) return { fieldErrors: { email: "Enter the email address we wrote to" } };
  const message = `If ${email} has a quote from us, a new link is on its way. Check your inbox in a minute. It works for 5 days.`;
  try {
    if (!(await allow("quote-link-fresh-ip", await clientIp(), 10, 60 * 60))) return { error: "We already sent several links. Wait a while, then try again." };
    if (!(await allow("quote-link-fresh", email, 3, 60 * 60))) return { message };
    const service = createServiceClient();
    const jar = await cookies();
    const old = (await readLinkToken(jar.get(LINK_COOKIE_OLD)?.value)) ?? (await readLinkToken(jar.get(LINK_COOKIE)?.value));
    // The link of a person in copy: a new one goes to them, and only if that is the address in copy.
    if (old?.colleagueId) {
      const { data: again } = await service.rpc("hub_quote_colleague_fresh_access", { p_colleague: old.colleagueId, p_email: email });
      if (again) after(() => flushOutbox({ kind: "quote" }));
      return { message };
    }
    const { data: hit } = await service.rpc("hub_find_account_by_email", { p_email: email });
    const userId = hit?.[0]?.user_id;
    if (!userId) return { message };
    // The request of the link this browser opened, when it belongs to that account.
    const { data: queued } = await service.rpc("hub_quote_fresh_access", { p_user: userId, ...(old && old.userId === userId ? { p_quote: old.quoteId } : {}) });
    if (queued) after(() => flushOutbox({ kind: "quote" }));
  } catch (e) {
    console.error("requestFreshLink", e instanceof Error ? e.message : e);
  }
  return { message };
}

/** Signed in as someone else: sign that account out here, then show the quote the link is for. */
export async function switchAccountForLink() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/quote-link");
}

import "server-only";
import { cache } from "react";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import { buildClientAlert, needsFirstQuestions, type Intake } from "@/lib/hub/intake";
import { HOST_AGENCY_TYPE } from "@/lib/hub/profile-requirements";
import { needsWelcome, type Viewer } from "@/lib/auth";

const COLUMNS = "first_run, books_through_host, host_agency, sold_costa_rica, has_client_now, questions_answered_at, questions_dismissed_at, client_alert_at";

/**
 * The signed-in advisor's sign-up answers, read once per request. Null when
 * there is no row (every account older than this feature) or the read fails:
 * a failed read must never stop someone at a screen, so it counts as "nothing to ask".
 */
export const getIntake = cache(async (userId: string): Promise<Intake | null> => {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.from("hub_advisor_intake").select(COLUMNS).eq("user_id", userId).maybeSingle();
    if (error) return null;
    return data;
  } catch {
    return null;
  }
});

/**
 * True while a first-run step is still owed: the name and host agency (accounts
 * that skipped the sign-up form) or the two short questions (accounts created
 * through the Hub's sign-up). The caller sends the advisor to /welcome with the
 * page they asked for. Accounts older than the questions are never held by them.
 */
export async function firstRunPending(viewer: Pick<Viewer, "id" | "profile">): Promise<boolean> {
  if (needsWelcome(viewer.profile)) return true;
  if (viewer.profile.role !== "agent") return false;
  return needsFirstQuestions(viewer.profile.role, await getIntake(viewer.id));
}

/**
 * Tells the quotes desk, once per advisor, that someone who just joined has a
 * client now: one email per shared mailbox in QUOTE_STAFF_EMAILS, through the
 * outbox. Safe to call again: the mark on the advisor's row and the outbox's
 * dedupe key both stop a second one. The caller sends the queue (flushOutbox). Whether the advisor goes on to send a
 * request is not looked at. Never throws.
 */
export async function alertClientNow(viewer: Pick<Viewer, "id" | "email" | "profile">): Promise<"queued" | "already" | "no-mailbox" | "failed"> {
  try {
    const supabase = createServiceClient();
    const { data: row } = await supabase.from("hub_advisor_intake").select("first_run, has_client_now, client_alert_at, host_agency, sold_costa_rica").eq("user_id", viewer.id).maybeSingle();
    if (!row?.has_client_now) return "failed";
    if (row.client_alert_at) return "already";
    const mailboxes = env.quoteStaffEmails;
    if (!mailboxes.length) return "no-mailbox";
    const p = viewer.profile;
    const rows = buildClientAlert(
      {
        id: viewer.id,
        name: p.full_name ?? [p.first_name, p.last_name].filter(Boolean).join(" "),
        business: p.is_independent ? "Independent" : p.company,
        email: viewer.email,
        hostAgency: row.host_agency,
        sold: row.sold_costa_rica,
        isNew: row.first_run,
      },
      mailboxes,
    );
    const { error } = await supabase.from("hub_email_outbox").upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true });
    if (error) {
      console.error("alertClientNow", error.message);
      return "failed";
    }
    await supabase.from("hub_advisor_intake").update({ client_alert_at: new Date().toISOString() }).eq("user_id", viewer.id).is("client_alert_at", null);
    return "queued";
  } catch (e) {
    console.error("alertClientNow", e instanceof Error ? e.message : e);
    return "failed";
  }
}

/**
 * The host agency an advisor gave, from their profile answers or from sign-up.
 * `answers` is null while they have none; `isHost`: they registered as a host agency themselves.
 */
export async function getHostAgency(userId: string): Promise<{ current: string | null; answers: Record<string, string> | null; isHost: boolean }> {
  const supabase = createServiceClient();
  const [form, intake] = await Promise.all([
    supabase.from("agent_verifications").select("answers").eq("user_id", userId).maybeSingle(),
    supabase.from("hub_advisor_intake").select("host_agency").eq("user_id", userId).maybeSingle(),
  ]);
  const error = form.error ?? intake.error;
  if (error) throw new Error(error.message);
  const answers = (form.data?.answers as Record<string, string> | null | undefined) ?? null;
  const current = answers?.host_affiliated === "no" ? null : (answers?.host_agency ?? intake.data?.host_agency ?? null);
  return { current, answers, isHost: answers?.partner_type === HOST_AGENCY_TYPE };
}

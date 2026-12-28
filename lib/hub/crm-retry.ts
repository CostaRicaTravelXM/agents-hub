import "server-only";
import type { Profile, Viewer } from "@/lib/auth";
import { env } from "@/lib/env";
import { claimCrmLead, ensureCrmLead, sendClaimedCrmLead } from "@/lib/hub/crm";
import { sendClaimedProfile, syncProfileToCrm } from "@/lib/hub/profile-sync";
import { createServiceClient } from "@/lib/supabase/server";
import { zohoConfigured } from "@/lib/zoho/client";

export type CrmSend = "lead" | "profile";

type Verification = { status: string; crm_synced_at: string | null; answers: unknown; crm_note_added: boolean };

/** The account the way the senders expect it, read with the service role (no signed-in user here). */
async function accountFor(userId: string): Promise<{ viewer: Viewer; verification: Verification | null } | null> {
  const supabase = createServiceClient();
  const [{ data: profile }, { data: verification }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    supabase.from("agent_verifications").select("status, crm_synced_at, answers, crm_note_added").eq("user_id", userId).maybeSingle(),
  ]);
  if (!profile) return null;
  const v = (verification as Verification | null) ?? null;
  return {
    viewer: {
      id: userId,
      email: (profile as Profile).email,
      profile: profile as Profile,
      permissions: {},
      roleName: "",
      profileCompleted: v?.status === "approved",
      profileSynced: Boolean(v?.crm_synced_at),
    },
    verification: v,
  };
}

/**
 * The hourly retry (app/api/cron/crm). The database hands out a small batch of
 * sends that failed, or were never tried, and whose last attempt is old enough:
 * one hour at first, then 2, 4 and 8 hours, so a send that keeps failing is
 * tried about three times a day and goes to the back of the queue each time.
 * One failure never stops the next send. Never throws.
 */
export async function retryFailedCrmSends(limit = 10): Promise<{ leads: number; profiles: number }> {
  const done = { leads: 0, profiles: 0 };
  const zoho = zohoConfigured();
  const leads = zoho || Boolean(env.n8nAgentsWebhookUrl);
  if (!leads) return done;
  try {
    const { data: due, error } = await createServiceClient().rpc("claim_crm_retries", { p_limit: limit, p_leads: leads, p_profiles: zoho });
    if (error) throw error;
    for (const row of due ?? []) {
      try {
        const account = await accountFor(row.user_id);
        if (!account) continue;
        if (row.kind === "lead") {
          await sendClaimedCrmLead(account.viewer);
          done.leads++;
        } else if (account.verification) {
          await sendClaimedProfile(account.viewer, account.verification);
          done.profiles++;
        }
      } catch (e) {
        console.error("retryFailedCrmSends", row.user_id, e);
      }
    }
  } catch (e) {
    console.error("retryFailedCrmSends", e);
  }
  return done;
}

/** Admin → Agents → "Try again": one send for one advisor, now. The caller has reset its counter. */
export async function sendCrmNow(userId: string, kind: CrmSend): Promise<void> {
  const account = await accountFor(userId);
  if (!account) return;
  if (kind === "lead") await ensureCrmLead(account.viewer);
  else await syncProfileToCrm({ ...account.viewer, profileSynced: false });
}

/**
 * An account the team created: its sign-up is put in the queue at once, so it
 * is never forgotten, even with Zoho off or down. Returns `send`, to run after
 * the page has answered; a send that fails stays in the queue for the hourly job.
 */
export async function queueLeadFor(userId: string): Promise<{ queued: boolean; send: () => Promise<void> }> {
  try {
    const account = await accountFor(userId);
    if (!account) return { queued: false, send: async () => {} };
    const claimed = await claimCrmLead(account.viewer);
    return { queued: claimed, send: async () => (claimed ? sendClaimedCrmLead(account.viewer) : undefined) };
  } catch (e) {
    console.error("queueLeadFor", e);
    return { queued: false, send: async () => {} };
  }
}

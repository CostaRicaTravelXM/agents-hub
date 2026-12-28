import "server-only";
import type { Viewer } from "@/lib/auth";
import { isStaff, needsWelcome } from "@/lib/auth";
import { env } from "@/lib/env";
import { createServiceClient } from "@/lib/supabase/server";
import { buildAgentsHubPayload, buildAgentsHubZohoLead } from "@/lib/hub/crm-payload";
import { addTags, createLead, findAdvisor, zohoConfigured } from "@/lib/zoho/client";

/** Written on a Zoho record that already existed when its owner joined the Hub. */
export const HUB_MEMBER_TAG = "Agents Hub member";
/** Written on the Zoho record of an advisor whose Hub account the team created (they wrote by email). */
export const STAFF_CREATED_TAG = "Hub account created by staff";

/**
 * Sends the lead once per account. Safe to call on every app render: the
 * database lease makes concurrent calls and retries harmless, and both senders
 * de-duplicate by email. Never throws.
 *
 * With the ZOHO_* values set the Hub talks to Zoho CRM itself: someone Zoho
 * already knows (a Contact, or a Lead from a campaign) is only tagged, so their
 * Lead Source and details stay as they are; anyone else becomes a new Lead.
 * Without those values it falls back to the n8n webhook, and with neither it skips.
 */
export async function ensureCrmLead(viewer: Viewer): Promise<void> {
  const direct = zohoConfigured();
  const url = env.n8nAgentsWebhookUrl;
  // TravelXM staff are not advisors, so they never become Agents Hub Leads.
  if ((!direct && !url) || needsWelcome(viewer.profile) || isStaff(viewer.profile)) return;
  try {
    const supabase = createServiceClient();
    const payload = buildAgentsHubPayload(viewer.profile, viewer.email);
    const { data: claimed, error } = await supabase.rpc("claim_hub_crm_lead", { p_user: viewer.id, p_payload: payload });
    if (error || !claimed) return;
    await sendClaimedCrmLead(viewer);
  } catch (e) {
    console.error("ensureCrmLead", e);
  }
}

/**
 * Puts the sign-up in the queue (hub_crm_leads) and takes its lease, whether or
 * not Zoho is connected right now. True when the caller should send it.
 */
export async function claimCrmLead(viewer: Viewer): Promise<boolean> {
  if (needsWelcome(viewer.profile) || isStaff(viewer.profile)) return false;
  const { data, error } = await createServiceClient().rpc("claim_hub_crm_lead", { p_user: viewer.id, p_payload: buildAgentsHubPayload(viewer.profile, viewer.email) });
  return !error && Boolean(data);
}

/**
 * The send itself, for a caller that already holds the lease: ensureCrmLead
 * above, or the hourly retry (lib/hub/crm-retry.ts). Never throws.
 */
export async function sendClaimedCrmLead(viewer: Viewer): Promise<void> {
  const direct = zohoConfigured();
  const url = env.n8nAgentsWebhookUrl;
  if (!direct && !url) return;
  try {
    const supabase = createServiceClient();
    const payload = buildAgentsHubPayload(viewer.profile, viewer.email);
    let lastError: string | null = null;
    let zohoRecordId: string | null = null;
    let zohoModule: "Leads" | "Contacts" | null = null;
    if (direct) {
      const found = await findAdvisor(viewer.email);
      if (!found.ok) lastError = found.message;
      else if (found.data) {
        const tagged = await addTags(found.data.module, found.data.id, [HUB_MEMBER_TAG]);
        if (tagged.ok) {
          zohoRecordId = found.data.id;
          zohoModule = found.data.module;
        } else lastError = tagged.message;
      } else {
        const res = await createLead(buildAgentsHubZohoLead(viewer.profile, viewer.email));
        if (!res.ok) lastError = res.message;
        else {
          zohoRecordId = res.data.id;
          zohoModule = res.data.module;
          // Zoho had the email after all (the search index can lag): tag it like any known record.
          if (!res.data.created) {
            const tagged = await addTags(res.data.module, res.data.id, [HUB_MEMBER_TAG]);
            if (!tagged.ok) lastError = tagged.message;
          }
        }
      }
      // An account the team created is marked, so a report in Zoho can tell them apart.
      // Tags only: no field is added to Zoho.
      if (!lastError && zohoRecordId && zohoModule) {
        const { data: origin } = await supabase.from("agent_verifications").select("staff_created_at").eq("user_id", viewer.id).maybeSingle();
        if (origin?.staff_created_at) {
          const marked = await addTags(zohoModule, zohoRecordId, [STAFF_CREATED_TAG]);
          if (!marked.ok) lastError = marked.message;
        }
      }
    } else {
      try {
        const res = await fetch(url!, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) lastError = `n8n responded ${res.status}`;
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
      }
    }
    await supabase
      .from("hub_crm_leads")
      .update(
        lastError
          ? { last_error: lastError }
          : { sent_at: new Date().toISOString(), last_error: null, ...(zohoRecordId ? { zoho_record_id: zohoRecordId } : {}) },
      )
      .eq("user_id", viewer.id);
  } catch (e) {
    console.error("sendClaimedCrmLead", e);
  }
}

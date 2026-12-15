import "server-only";
import type { Viewer } from "@/lib/auth";
import { isStaff } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { buildAgentsHubZohoLead } from "@/lib/hub/crm-payload";
import {
  CRM_PROFILE_FIELDS,
  answersFromCrm,
  answersNote,
  cleanAnswers,
  crmUpdateFromAnswers,
  missingAnswers,
  type ProfileAnswers,
} from "@/lib/hub/profile-requirements";
import {
  HOST_AGENCY_ACCOUNT,
  LEAD_STATUSES_BEFORE_VERIFIED,
  LEAD_STATUS_VERIFIED,
  PROFILE_TAG,
  ZOHO_LAYOUTS,
  type ZohoModule,
  type ZohoRecord,
} from "@/lib/zoho/fields";
import {
  addNote,
  addTags,
  createAccount,
  createLead,
  findAccountByName,
  findRecordByEmail,
  listAccounts,
  updateRecordLenient,
  zohoConfigured,
  type FoundAccount,
  type ZohoResult,
} from "@/lib/zoho/client";

export type CrmProfile = { module: ZohoModule; id: string; record: ZohoRecord; answers: ProfileAnswers };

/** The advisor's Zoho record with what it already answers. Contacts first, then Leads. */
export async function findCrmProfile(email: string): Promise<ZohoResult<CrmProfile | null>> {
  for (const zohoModule of ["Contacts", "Leads"] as const) {
    const res = await findRecordByEmail(zohoModule, email, CRM_PROFILE_FIELDS[zohoModule]);
    if (!res.ok) return res;
    if (res.data) return { ok: true, data: { ...res.data, answers: answersFromCrm(zohoModule, res.data.record) } };
  }
  return { ok: true, data: null };
}

/**
 * Whether a signed-in address may be matched to a Zoho record. Zoho is looked up
 * by email, so an address nobody proved they own must never open someone's record.
 */
export async function emailConfirmed(userId: string): Promise<boolean> {
  const { data } = await createServiceClient().auth.admin.getUserById(userId);
  return Boolean(data.user?.email_confirmed_at);
}

const HOST_LIST_TTL_MS = 60 * 60 * 1000;
let hostAgencies: { at: number; list: FoundAccount[] } | null = null;

/** Host agencies in Zoho, for the form's list. Empty when Zoho cannot be read: the form then takes the name as typed. */
export async function listHostAgencies(): Promise<FoundAccount[]> {
  if (hostAgencies && Date.now() - hostAgencies.at < HOST_LIST_TTL_MS) return hostAgencies.list;
  if (!zohoConfigured()) return [];
  const res = await listAccounts(HOST_AGENCY_ACCOUNT.field, HOST_AGENCY_ACCOUNT.value);
  if (!res.ok) return hostAgencies?.list ?? [];
  const list = [...res.data].sort((a, b) => a.name.localeCompare(b.name));
  hostAgencies = { at: Date.now(), list };
  return list;
}

/** Only for tests. */
export function resetHostAgencies() {
  hostAgencies = null;
}

/**
 * Runs after a page render, like ensureCrmLead. Never throws.
 *
 * - Profile not completed: asks Zoho (at most once a day) whether the advisor's
 *   record already holds every answer, and if so completes the profile with no form.
 * - Profile completed in the form but not in Zoho yet: sends it.
 */
export async function ensureAgentProfile(viewer: Viewer): Promise<void> {
  if (!zohoConfigured() || isStaff(viewer.profile)) return;
  try {
    if (viewer.profileCompleted) {
      if (!viewer.profileSynced) await syncProfileToCrm(viewer);
      return;
    }
    const supabase = createServiceClient();
    const { data: claimed } = await supabase.rpc("claim_profile_crm_check", { p_user: viewer.id });
    if (!claimed) return;
    const found = await findCrmProfile(viewer.email);
    if (!found.ok || !found.data || missingAnswers(found.data.answers, { fromCrm: true }).length) return;
    const { error } = await supabase.rpc("complete_agent_profile", {
      p_user: viewer.id,
      p_answers: {},
      p_via: "crm",
      p_zoho_module: found.data.module,
      p_zoho_record_id: found.data.id,
    });
    if (!error) await markCompletedInCrm(found.data);
  } catch (e) {
    console.error("ensureAgentProfile", e);
  }
}

async function markCompletedInCrm(target: { module: ZohoModule; id: string; record: ZohoRecord }): Promise<string | null> {
  const tagged = await addTags(target.module, target.id, [PROFILE_TAG]);
  return tagged.ok ? null : tagged.message;
}

/**
 * Sends a completed profile to Zoho once. Safe to call again: the database
 * lease stops concurrent runs, answers only fill empty fields, and the note is
 * written a single time. A failure is stored and retried on a later visit.
 */
export async function syncProfileToCrm(viewer: Viewer): Promise<void> {
  if (!zohoConfigured()) return;
  const supabase = createServiceClient();
  try {
    const { data: rows, error } = await supabase.rpc("claim_profile_crm_sync", { p_user: viewer.id });
    const row = rows?.[0];
    if (error || !row) return;
    const answers = cleanAnswers(row.answers as Record<string, unknown>);
    const result = await sendProfile(viewer, answers, row.crm_note_added);
    await supabase
      .from("agent_verifications")
      .update({
        ...(result.target ? { zoho_module: result.target.module, zoho_record_id: result.target.id } : {}),
        crm_note_added: result.noteAdded,
        crm_sync_error: result.errors.length ? result.errors.join(" | ").slice(0, 1000) : null,
        // Sent when the record itself was written; a problem with the note or the
        // agency link is kept in crm_sync_error and tried again.
        ...(result.done ? { crm_synced_at: new Date().toISOString() } : {}),
      })
      .eq("user_id", viewer.id);
  } catch (e) {
    console.error("syncProfileToCrm", e);
  }
}

type SendResult = { target: { module: ZohoModule; id: string } | null; noteAdded: boolean; errors: string[]; done: boolean };

async function sendProfile(viewer: Viewer, answers: ProfileAnswers, noteAlreadyAdded: boolean): Promise<SendResult> {
  const errors: string[] = [];
  const out: SendResult = { target: null, noteAdded: noteAlreadyAdded, errors, done: false };

  // 1. The advisor's record, or a new Lead (sign-up may not have reached Zoho yet).
  let found = await findCrmProfile(viewer.email);
  if (!found.ok) return { ...out, errors: [found.message] };
  if (!found.data) {
    const created = await createLead({ ...buildAgentsHubZohoLead(viewer.profile, viewer.email), Layout: { id: ZOHO_LAYOUTS.leadsTravelAgents }, ...(answers.partner_type ? { Partner_Type: answers.partner_type } : {}) });
    if (!created.ok) return { ...out, errors: [created.message] };
    // Zoho had the email after all (its search index can lag): never write over a record we could not read.
    if (!created.data.created) return { ...out, target: created.data, errors: ["Zoho has this email but the record could not be read yet"] };
    found = { ok: true, data: { module: "Leads", id: created.data.id, record: { Layout: { id: ZOHO_LAYOUTS.leadsTravelAgents }, Lead_Status: "", Partner_Type: answers.partner_type }, answers: {} } };
  }
  const target = found.data!;
  out.target = { module: target.module, id: target.id };

  // 2. The host agency: the Account picked from the list, the one with the name typed, or a new one.
  let hostAccountId: string | null = null;
  let agencyPending = false;
  if (answers.host_affiliated === "yes" && answers.host_agency) {
    if (answers.host_agency_id && /^\d{5,25}$/.test(answers.host_agency_id)) hostAccountId = answers.host_agency_id;
    else {
      const existing = await findAccountByName(answers.host_agency);
      if (existing.ok && existing.data) hostAccountId = existing.data.id;
      else if (existing.ok) {
        const created = await createAccount({
          Account_Name: answers.host_agency.slice(0, 200),
          Layout: { id: ZOHO_LAYOUTS.accountsTravelAgents },
          [HOST_AGENCY_ACCOUNT.field]: HOST_AGENCY_ACCOUNT.value,
          Account_Status: HOST_AGENCY_ACCOUNT.status,
          Description: `Added from the Agents Hub profile of ${viewer.email}. Typed by the advisor; please check the name.`,
        });
        if (created.ok) {
          hostAccountId = created.data.id;
          if (created.data.created) resetHostAgencies();
        } else {
          agencyPending = true;
          errors.push(`Host agency not created: ${created.message}`);
        }
      } else {
        agencyPending = true;
        errors.push(`Host agency not looked up: ${existing.message}`);
      }
    }
  }

  // 3. The answers, into empty fields only.
  const update = crmUpdateFromAnswers(target.module, target.record, answers, hostAccountId);
  if (target.module === "Leads") {
    // A Lead on the plain layout has none of the profile fields: Zoho would drop them.
    const layout = (target.record.Layout as { id?: string } | null | undefined)?.id;
    if (!layout || layout === ZOHO_LAYOUTS.leadsStandard) update.Layout = { id: ZOHO_LAYOUTS.leadsTravelAgents };
    const status = typeof target.record.Lead_Status === "string" ? target.record.Lead_Status : "";
    if (LEAD_STATUSES_BEFORE_VERIFIED.includes(status)) update.Lead_Status = LEAD_STATUS_VERIFIED;
  }
  const updated = await updateRecordLenient(target.module, target.id, update);
  if (!updated.ok) return { ...out, errors: [...errors, updated.message] };
  if (updated.data.dropped.length) errors.push(`Already used by another Zoho record, so left out: ${updated.data.dropped.join(", ")}`);

  const tagError = await markCompletedInCrm(target);
  if (tagError) return { ...out, errors: [...errors, tagError] };

  // 4. The full copy of the answers, once.
  if (!out.noteAdded) {
    const note = await addNote(target.module, target.id, "Agents Hub profile", answersNote(answers));
    if (note.ok) out.noteAdded = true;
    else errors.push(`Note not added: ${note.message}`);
  }

  // Retried while the agency or the note is still owed (5 tries in all).
  out.done = !agencyPending && out.noteAdded;
  return out;
}

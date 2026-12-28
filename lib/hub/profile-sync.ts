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
  PROFILE_EDIT_FIELDS,
  profileEditChanges,
  tidyAnswers,
  type HubDetails,
  type HubSide,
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
  getAccountFields,
  listAccounts,
  updateRecordLenient,
  zohoConfigured,
  type FoundAccount,
  type ZohoResult,
} from "@/lib/zoho/client";
import { intakeNoteLines } from "@/lib/hub/intake";

export type CrmProfile = { module: ZohoModule; id: string; record: ZohoRecord; answers: ProfileAnswers };

const hubSide = (viewer: Viewer): HubSide => ({ independent: Boolean(viewer.profile.is_independent) });

/**
 * The advisor's Zoho record with what it already answers. Contacts first, then Leads.
 * `hub` says whether the advisor told the Hub they work alone: without that, a
 * Company "Independent" in Zoho is not taken as their answer.
 */
export async function findCrmProfile(email: string, hub?: HubSide): Promise<ZohoResult<CrmProfile | null>> {
  for (const zohoModule of ["Contacts", "Leads"] as const) {
    const res = await findRecordByEmail(zohoModule, email, CRM_PROFILE_FIELDS[zohoModule]);
    if (!res.ok) return res;
    if (res.data) return { ok: true, data: { ...res.data, answers: answersFromCrm(zohoModule, res.data.record, hub) } };
  }
  return { ok: true, data: null };
}

/** The work's answer, or `fallback` when it takes longer than `ms`. The work itself is left to finish. */
function withTimeout<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    work.then(
      (value) => (clearTimeout(timer), resolve(value)),
      () => (clearTimeout(timer), resolve(fallback)),
    );
  });
}

export type CrmLookup = {
  /** False when Zoho gave no answer in time or answered with an error. */
  reachable: boolean;
  known: ProfileAnswers;
  target: { module: ZohoModule; id: string } | null;
};

/**
 * What Zoho already knows about this advisor, for the completion form, waiting
 * at most `timeoutMs`. Read only for a proven email. When Zoho is slow or down
 * the form does not wait or fail: it asks every question, and the answers are
 * sent to Zoho later.
 */
export async function lookupCrmProfile(viewer: Viewer, timeoutMs: number): Promise<CrmLookup> {
  const nothing: CrmLookup = { reachable: true, known: {}, target: null };
  const unreachable: CrmLookup = { reachable: false, known: {}, target: null };
  if (!zohoConfigured()) return nothing;
  const work = (async (): Promise<CrmLookup> => {
    if (!(await emailConfirmed(viewer.id))) return nothing;
    const found = await findCrmProfile(viewer.email, hubSide(viewer));
    if (!found.ok) return unreachable;
    if (!found.data) return nothing;
    return { reachable: true, known: found.data.answers, target: { module: found.data.module, id: found.data.id } };
  })();
  return withTimeout(work, timeoutMs, unreachable);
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

/**
 * Host agencies in Zoho, for the form's list. Empty when Zoho cannot be read: the form then takes the name as typed.
 * Agencies an advisor typed and nobody has checked yet ("Pending Verification") are not offered to others.
 * With `timeoutMs` the page does not wait longer than that; the list is still loaded for the next visit.
 */
export async function listHostAgencies(timeoutMs?: number): Promise<FoundAccount[]> {
  if (hostAgencies && Date.now() - hostAgencies.at < HOST_LIST_TTL_MS) return hostAgencies.list;
  // Zoho not connected: the last list the Hub kept (empty until Zoho has been read once).
  if (!zohoConfigured()) return storedHostAgencies();
  const work = (async () => {
    const res = await listAccounts(HOST_AGENCY_ACCOUNT.field, HOST_AGENCY_ACCOUNT.value, 1000, { field: "Account_Status", value: HOST_AGENCY_ACCOUNT.status });
    if (!res.ok) return hostAgencies?.list ?? storedHostAgencies();
    const list = [...res.data].sort((a, b) => a.name.localeCompare(b.name));
    hostAgencies = { at: Date.now(), list };
    await storeHostAgencies(list);
    return list;
  })();
  return timeoutMs ? withTimeout(work, timeoutMs, hostAgencies?.list ?? []) : work;
}

/**
 * The Hub's own copy of that list (public.hub_host_agencies), so the suggestions
 * survive a slow or unreachable Zoho and a cold start. Never throws.
 */
async function storedHostAgencies(): Promise<FoundAccount[]> {
  try {
    const { data, error } = await createServiceClient().from("hub_host_agencies").select("zoho_account_id, name").order("name").limit(2000);
    if (error || !data) return [];
    return data.map((r) => ({ id: r.zoho_account_id, name: r.name }));
  } catch {
    return [];
  }
}

/** Replaces the copy with what Zoho just answered. An empty answer is not stored: it is more likely a fault than the truth. */
async function storeHostAgencies(list: FoundAccount[]): Promise<void> {
  if (!list.length) return;
  try {
    const supabase = createServiceClient();
    const now = new Date().toISOString();
    const { error } = await supabase.from("hub_host_agencies").upsert(list.map((a) => ({ zoho_account_id: a.id, name: a.name.slice(0, 200), synced_at: now })), { onConflict: "zoho_account_id" });
    // What Zoho no longer lists (renamed away, unverified, deleted) leaves the copy too.
    if (!error) await supabase.from("hub_host_agencies").delete().lt("synced_at", now);
  } catch (e) {
    console.error("storeHostAgencies", e instanceof Error ? e.message : e);
  }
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
    const found = await findCrmProfile(viewer.email, hubSide(viewer));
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
    await sendClaimedProfile(viewer, row);
  } catch (e) {
    console.error("syncProfileToCrm", e);
  }
}

/**
 * The send itself, for a caller that already holds the lease: syncProfileToCrm
 * above, or the hourly retry (lib/hub/crm-retry.ts). Never throws.
 */
export async function sendClaimedProfile(viewer: Viewer, row: { answers: unknown; crm_note_added: boolean }): Promise<void> {
  if (!zohoConfigured()) return;
  const supabase = createServiceClient();
  try {
    // Tidied again here: rows completed before the database did it can hold stale follow-ups.
    const answers = tidyAnswers(cleanAnswers(row.answers as Record<string, unknown>));
    const result = await sendProfile(viewer, answers, row.crm_note_added, await signupNoteLines(viewer.id));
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
    console.error("sendClaimedProfile", e);
  }
}

/**
 * The two sign-up questions as lines of the note. They have no Zoho field yet
 * (see ZOHO_INTAKE_FIELDS in lib/zoho/fields.ts), so the note is where the team reads them. Never throws.
 */
async function signupNoteLines(userId: string): Promise<string[]> {
  try {
    const { data } = await createServiceClient().from("hub_advisor_intake").select("sold_costa_rica, has_client_now, questions_answered_at").eq("user_id", userId).maybeSingle();
    return intakeNoteLines(data);
  } catch {
    return [];
  }
}

/**
 * The Zoho Account of a host agency: the one picked from the list, the one with this
 * name, or a new one waiting for the team to check it. `pending`: Zoho failed, try again.
 */
async function hostAccount(name: string, pickedId: string | undefined, advisorEmail: string): Promise<{ id: string | null; pending: boolean; error: string | null }> {
  const found = (id: string) => ({ id, pending: false, error: null });
  const failed = (error: string) => ({ id: null, pending: true, error });
  if (pickedId && /^\d{5,25}$/.test(pickedId)) return found(pickedId);
  // Among host agencies only: the advisor's own agency can carry the same name.
  const existing = await findAccountByName(name, HOST_AGENCY_ACCOUNT);
  if (!existing.ok) return failed(`Host agency not looked up: ${existing.message}`);
  if (existing.data) return found(existing.data.id);
  const created = await createAccount({
    Account_Name: name.slice(0, 200),
    Layout: { id: ZOHO_LAYOUTS.accountsTravelAgents },
    [HOST_AGENCY_ACCOUNT.field]: HOST_AGENCY_ACCOUNT.value,
    Account_Status: HOST_AGENCY_ACCOUNT.status,
    Description: `Added from the Agents Hub profile of ${advisorEmail}. Typed by the advisor; please check the name.`,
  });
  if (!created.ok) return failed(`Host agency not created: ${created.message}`);
  if (created.data.created) {
    resetHostAgencies();
    return found(created.data.id);
  }
  // Zoho has an Account with this name that the host agency search did not
  // return: a host agency added a moment ago, or an Account of another kind.
  const account = await getAccountFields(created.data.id, [HOST_AGENCY_ACCOUNT.field]);
  if (!account.ok) return failed(`Host agency not checked: ${account.message}`);
  if (account.data?.[HOST_AGENCY_ACCOUNT.field] === HOST_AGENCY_ACCOUNT.value) return found(created.data.id);
  return { id: null, pending: false, error: `Host agency not linked: Zoho has an Account named "${name}" that is not a host agency. The name is on the record and in the note; link it by hand if it is right.` };
}

type SendResult = { target: { module: ZohoModule; id: string } | null; noteAdded: boolean; errors: string[]; done: boolean };

async function sendProfile(viewer: Viewer, answers: ProfileAnswers, noteAlreadyAdded: boolean, extraNoteLines: string[] = []): Promise<SendResult> {
  const errors: string[] = [];
  const out: SendResult = { target: null, noteAdded: noteAlreadyAdded, errors, done: false };

  // 1. The advisor's record, or a new Lead (sign-up may not have reached Zoho yet).
  let found = await findCrmProfile(viewer.email, hubSide(viewer));
  if (!found.ok) return { ...out, errors: [found.message] };
  if (!found.data) {
    const lead = buildAgentsHubZohoLead(viewer.profile, viewer.email);
    const created = await createLead({ ...lead, Layout: { id: ZOHO_LAYOUTS.leadsTravelAgents }, ...(answers.partner_type ? { Partner_Type: answers.partner_type } : {}) });
    if (!created.ok) return { ...out, errors: [created.message] };
    // Zoho had the email after all (its search index can lag): never write over a record we could not read.
    if (!created.data.created) return { ...out, target: created.data, errors: ["Zoho has this email but the record could not be read yet"] };
    found = { ok: true, data: { module: "Leads", id: created.data.id, record: { Layout: { id: ZOHO_LAYOUTS.leadsTravelAgents }, Lead_Status: "", Partner_Type: answers.partner_type, Company: lead.Company }, answers: {} } };
  }
  const target = found.data!;
  out.target = { module: target.module, id: target.id };

  // 2. The host agency: the Account picked from the list, the one with the name typed, or a new one.
  const host = answers.host_affiliated === "yes" && answers.host_agency ? await hostAccount(answers.host_agency, answers.host_agency_id, viewer.email) : null;
  if (host?.error) errors.push(host.error);

  // 3. The answers, into empty fields only.
  const update = crmUpdateFromAnswers(target.module, target.record, answers, host?.id, hubSide(viewer));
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
    const note = await addNote(target.module, target.id, "Agents Hub profile", answersNote(answers, new Date(), extraNoteLines));
    if (note.ok) out.noteAdded = true;
    else errors.push(`Note not added: ${note.message}`);
  }

  // Retried while the agency or the note is still owed (5 tries in all).
  out.done = !host?.pending && out.noteAdded;
  return out;
}

export const PROFILE_EDIT_NOTE = "Profile changed in the Agents Hub";

/**
 * Passes an edit made on the profile page on to Zoho, after the save. Zoho's
 * own values are never overwritten: empty fields are filled, and for a detail
 * Zoho holds differently one note lists "old → new" so the team can decide.
 * `viewer` is the account as it was before the save, `next` what was saved.
 * Runs after the response, fails quietly, and never for staff or an unproven email.
 * `host`: the host agency, only when this save changed it (null: they have none now).
 * An agency Zoho does not have yet is created there.
 */
export async function pushProfileEdit(viewer: Viewer, next: HubDetails, host?: { name: string | null; id?: string }): Promise<void> {
  if (!zohoConfigured() || isStaff(viewer.profile)) return;
  try {
    if (!(await emailConfirmed(viewer.id))) return;
    for (const zohoModule of ["Contacts", "Leads"] as const) {
      const found = await findRecordByEmail(zohoModule, viewer.email, PROFILE_EDIT_FIELDS[zohoModule]);
      if (!found.ok) return void console.error("pushProfileEdit", found.message);
      if (!found.data) continue;
      const { fill, differences } = profileEditChanges(zohoModule, found.data.record, viewer.profile, next);
      if (host) {
        const account = host.name ? await hostAccount(host.name, host.id, viewer.email) : null;
        if (account?.error) console.error("pushProfileEdit", account.error);
        // Zoho failed: the hourly retry sends the completed profile again, host agency included.
        if (account?.pending) await createServiceClient().from("agent_verifications").update({ crm_synced_at: null, crm_sync_attempts: 0, crm_sync_error: account.error }).eq("user_id", viewer.id).not("crm_synced_at", "is", null);
        const inZoho = answersFromCrm(zohoModule, found.data.record).host_agency;
        if (!inZoho && host.name) Object.assign(fill, crmUpdateFromAnswers(zohoModule, found.data.record, { host_affiliated: "yes", host_agency: host.name }, account?.id));
        else if (inZoho && inZoho.toLowerCase() !== host.name?.toLowerCase()) differences.push(`Host agency: ${inZoho} → ${host.name ?? "none"}`);
      }
      if (Object.keys(fill).length) {
        const updated = await updateRecordLenient(zohoModule, found.data.id, fill);
        if (!updated.ok) console.error("pushProfileEdit", updated.message);
      }
      if (differences.length) {
        const body = [`The advisor changed these details in the Agents Hub on ${new Date().toISOString().slice(0, 10)}.`, "Zoho still has the old values (first), the Hub has the new ones (second). Update Zoho if the new ones are right.", "", ...differences].join("\n");
        const note = await addNote(zohoModule, found.data.id, PROFILE_EDIT_NOTE, body);
        if (!note.ok) console.error("pushProfileEdit", note.message);
      }
      return;
    }
    // Not in Zoho yet: sign-up creates the Lead (ensureCrmLead), with these details.
  } catch (e) {
    console.error("pushProfileEdit", e);
  }
}

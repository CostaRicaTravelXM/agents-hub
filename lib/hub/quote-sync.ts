import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import type { Tables } from "@/lib/database.types";
import { buildAgentsHubZohoLead } from "@/lib/hub/crm-payload";
import { flushOutbox } from "@/lib/hub/email-outbox";
import { isQuoteStatus, statusFromZoho, travelersLabel, tripDates, zohoStage, type QuoteStatus } from "@/lib/hub/quote-stages";
import { ADVISOR_ACCOUNT, HOST_AFFILIATED_FIELD, INDEPENDENT_ACCOUNT, INDEPENDENT_COMPANY, QUOTE_TAG, ZOHO_LAYOUTS, buildZohoDeal } from "@/lib/zoho/fields";
import {
  addNote,
  addTags,
  convertLead,
  createAccount,
  createDeal,
  createLead,
  findAccountByName,
  findRecordByEmail,
  getDeals,
  updateDeal,
  updateRecord,
  zohoConfigured,
  type ZohoResult,
} from "@/lib/zoho/client";

type Service = ReturnType<typeof createServiceClient>;
type Quote = Tables<"hub_quote_requests">;
type AdvisorProfile = Pick<Tables<"profiles">, "id" | "email" | "role" | "full_name" | "first_name" | "last_name" | "company" | "phone" | "is_independent">;

export type AdvisorTarget = { contactId: string; accountId: string | null; ownerId: string | null; notice: string | null };
type SavedTarget = { zoho_contact_id: string | null; zoho_account_id: string | null; zoho_owner_id: string | null; answers?: unknown };

const idOf = (v: unknown) => (v && typeof v === "object" && typeof (v as { id?: unknown }).id === "string" ? (v as { id: string }).id : null);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const failed = (message: string): ZohoResult<never> => ({ ok: false, reason: "http", message });

/**
 * The Account an advisor belongs under: the one with exactly their agency's
 * name, the shared one for advisors with no agency, or a new one with that
 * name. A name that only looks similar is never matched.
 */
const isPlaceholderCompany = (company: string) => !company || company.toLowerCase() === INDEPENDENT_COMPANY.toLowerCase();

/** Says which step Zoho refused, so the reason in Admin can be acted on without opening Zoho. */
const at = <T>(step: string, result: ZohoResult<T>): ZohoResult<T> => (result.ok ? result : { ...result, message: `${step}: ${result.message}` });

/**
 * Whether the advisor works under a host agency: what they answered in the Hub,
 * else what their Zoho record says. The Hub's answer goes first because the
 * form only asks what Zoho did not know, and an imported record can be wrong.
 */
function underHostAgency(hubAnswers: unknown, record: Record<string, unknown>): boolean {
  const answered = hubAnswers && typeof hubAnswers === "object" ? (hubAnswers as Record<string, unknown>).host_affiliated : null;
  if (answered === "yes") return true;
  if (answered === "no") return false;
  const inZoho = record[HOST_AFFILIATED_FIELD];
  return inZoho === true || str(inZoho).toLowerCase() === "yes";
}

async function resolveAccount(agency: string, advisorEmail: string, underHost: boolean): Promise<ZohoResult<{ id: string; created: boolean }>> {
  const shared = isPlaceholderCompany(agency);
  const name = shared ? INDEPENDENT_ACCOUNT : agency;
  const existing = await findAccountByName(name);
  if (!existing.ok) return at("Account not looked up", existing);
  if (existing.data) return { ok: true, data: { id: existing.data.id, created: false } };
  return at(
    "Account not created",
    await createAccount({
      Account_Name: name.slice(0, 200),
      Layout: { id: ZOHO_LAYOUTS.accountsTravelAgents },
      // Mandatory on this layout: Zoho answers MANDATORY_NOT_FOUND without it.
      [ADVISOR_ACCOUNT.field]: underHost && !shared ? ADVISOR_ACCOUNT.underHost : ADVISOR_ACCOUNT.independent,
      Description: `Added by the Agents Hub when ${advisorEmail} asked for a quote. Please check the name.`,
    }),
  );
}

/**
 * Makes sure the advisor is a Contact under an Account, changing as little as
 * possible:
 *
 * - known from an earlier quote: nothing is asked of Zoho;
 * - already a Contact with an Account: used as it is;
 * - a Contact without an Account: only the empty Account is filled;
 * - still a Lead: converted once, into the Account with their agency's name;
 * - not in Zoho yet: a Lead is made first, then converted.
 *
 * The advisor is always looked up by email, Contacts first, because the team
 * may have converted the Lead by hand since the last visit.
 */
export async function ensureAdvisorContact(profile: AdvisorProfile, saved: SavedTarget | null): Promise<ZohoResult<AdvisorTarget>> {
  if (saved?.zoho_contact_id && saved.zoho_account_id) {
    return { ok: true, data: { contactId: saved.zoho_contact_id, accountId: saved.zoho_account_id, ownerId: saved.zoho_owner_id, notice: null } };
  }
  const email = profile.email;
  const ownAgency = profile.is_independent ? "" : str(profile.company);
  const hubAnswers = saved?.answers;

  const contact = at("Contact not looked up", await findRecordByEmail("Contacts", email, CONTACT_FIELDS));
  if (!contact.ok) return contact;
  if (contact.data) return fromContact(contact.data.id, contact.data.record, ownAgency, email, hubAnswers);

  let lead = at("Lead not looked up", await findRecordByEmail("Leads", email, ["Company", "Owner", HOST_AFFILIATED_FIELD]));
  if (!lead.ok) return lead;
  if (!lead.data) {
    // Sign-up has not reached Zoho yet: the Lead is made the way sign-up makes it.
    const created = at("Lead not created", await createLead({ ...buildAgentsHubZohoLead(profile, email), Layout: { id: ZOHO_LAYOUTS.leadsTravelAgents } }));
    if (!created.ok) return created;
    if (created.data.module === "Contacts") {
      const again = at("Contact not looked up", await findRecordByEmail("Contacts", email, CONTACT_FIELDS));
      if (!again.ok) return again;
      return again.data ? fromContact(again.data.id, again.data.record, ownAgency, email, hubAnswers) : failed("Zoho has this email as a Contact but it cannot be read yet");
    }
    lead = { ok: true, data: { module: "Leads", id: created.data.id, record: { Company: ownAgency } } };
  }

  const agency = str(lead.data!.record.Company) || ownAgency;
  const account = await resolveAccount(agency, email, underHostAgency(hubAnswers, lead.data!.record));
  if (!account.ok) return account;
  // Zoho only converts a Lead into an Account that carries the Lead's company name.
  // "Independent" is a placeholder the Hub itself wrote (the field is mandatory), so
  // it is replaced by the shared Account's name. A real company name is never changed.
  if (isPlaceholderCompany(str(lead.data!.record.Company))) {
    const renamed = await updateRecord("Leads", lead.data!.id, { Company: INDEPENDENT_ACCOUNT });
    if (!renamed.ok) return failed(`The Lead could not be prepared for conversion: ${renamed.message}`);
  }
  const converted = at("Lead not converted", await convertLead(lead.data!.id, account.data.id));
  if (!converted.ok) return converted;
  if ("alreadyConverted" in converted.data) {
    const again = at("Contact not looked up", await findRecordByEmail("Contacts", email, CONTACT_FIELDS));
    if (!again.ok) return again;
    return again.data ? fromContact(again.data.id, again.data.record, ownAgency, email, hubAnswers) : failed("The Lead was converted in Zoho but its Contact cannot be read yet");
  }
  return {
    ok: true,
    data: {
      contactId: converted.data.contactId,
      accountId: converted.data.accountId,
      ownerId: idOf(lead.data!.record.Owner),
      notice: account.data.created ? "A new Account was created in Zoho for this advisor's agency. Check it is not a duplicate." : null,
    },
  };
}

const CONTACT_FIELDS = ["Account_Name", "Owner", HOST_AFFILIATED_FIELD] as const;

async function fromContact(contactId: string, record: Record<string, unknown>, ownAgency: string, email: string, hubAnswers: unknown): Promise<ZohoResult<AdvisorTarget>> {
  const ownerId = idOf(record.Owner);
  const notices: string[] = [];
  // A Lead with the same email next to the Contact is left alone and pointed out to the team.
  const lead = await findRecordByEmail("Leads", email, []);
  if (lead.ok && lead.data) notices.push("Zoho has both a Contact and a Lead with this email. The Contact was used; the Lead was left as it is.");

  let accountId = idOf(record.Account_Name);
  if (!accountId) {
    const account = await resolveAccount(ownAgency, email, underHostAgency(hubAnswers, record));
    if (!account.ok) return account;
    accountId = account.data.id;
    // Only the empty Account is filled; nothing else on the Contact is touched.
    const linked = await updateRecord("Contacts", contactId, { Account_Name: { id: accountId } });
    if (!linked.ok) notices.push(`The Contact could not be linked to its Account: ${linked.message}`);
    if (account.data.created) notices.push("A new Account was created in Zoho for this advisor's agency. Check it is not a duplicate.");
  }
  return { ok: true, data: { contactId, accountId, ownerId, notice: notices.join(" ") || null } };
}

function requestNote(q: Quote, advisor: AdvisorProfile): string {
  const line = (label: string, value: string | number | null | undefined) => (value === null || value === undefined || value === "" ? null : `${label}: ${value}`);
  return [
    line("Advisor", `${advisor.full_name || advisor.email} <${advisor.email}>`),
    line("Trip", q.title),
    line("Destination", q.destination),
    line("Dates", tripDates(q.start_date, q.end_date, q.flexible_dates)),
    line("Travelers", travelersLabel(q.adults, q.children)),
    line("Rooms", q.rooms),
    line("Budget per person (USD)", q.budget_per_person),
    line("Departure city", q.departure_city),
    line("Purpose", q.purpose),
    line("Interests", q.interests),
    line("From the Hub page", q.source_title),
    q.notes ? `\n${q.notes}` : null,
    `\nHub request #${q.id}: ${env.appUrl.replace(/\/+$/, "")}/admin/quotes/${q.id}`,
  ].filter(Boolean).join("\n");
}

/**
 * Does whatever one request still owes Zoho, in order: the advisor's Contact,
 * the Booking, its tag and note, the current stage, and the messages as notes.
 * Safe to call at any time and more than once: the database lease keeps two
 * runs apart, and every step remembers that it was done. Never throws.
 */
export async function syncQuote(quoteId: number): Promise<void> {
  if (!zohoConfigured()) return;
  const supabase = createServiceClient();
  try {
    const { data: rows, error } = await supabase.rpc("claim_hub_quote_sync", { p_quote: quoteId });
    const q = rows?.[0];
    if (error || !q) return;
    let patch: Partial<Quote>;
    try {
      patch = await sendQuote(supabase, q);
    } catch (e) {
      patch = { crm_sync_error: (e instanceof Error ? e.message : String(e)).slice(0, 1000) };
    }
    await supabase.from("hub_quote_requests").update({ ...patch, crm_claimed_at: null }).eq("id", quoteId);
  } catch (e) {
    console.error("syncQuote", e instanceof Error ? e.message : e);
  }
}

async function sendQuote(supabase: Service, q: Quote): Promise<Partial<Quote>> {
  const { data: advisor } = await supabase
    .from("profiles")
    .select("id, email, role, full_name, first_name, last_name, company, phone, is_independent")
    .eq("id", q.agent_id)
    .single();
  if (!advisor) return { crm_sync_error: "The advisor's account no longer exists" };
  // The team can raise a request to try the screens; it never becomes a Booking.
  if (advisor.role !== "agent") return { crm_sync_error: "Raised from a team account, so it was not sent to Zoho CRM.", crm_attempts: 8 };

  const errors: string[] = [];
  const patch: Partial<Quote> = {};
  let dealId = q.zoho_deal_id;

  if (!dealId) {
    const { data: saved } = await supabase.from("agent_verifications").select("zoho_contact_id, zoho_account_id, zoho_owner_id, answers").eq("user_id", q.agent_id).maybeSingle();
    const target = await ensureAdvisorContact(advisor, saved);
    if (!target.ok) return { crm_sync_error: `Advisor not ready in Zoho: ${target.message}`.slice(0, 1000) };
    await supabase
      .from("agent_verifications")
      .update({ zoho_contact_id: target.data.contactId, zoho_account_id: target.data.accountId, zoho_owner_id: target.data.ownerId, zoho_module: "Contacts", zoho_record_id: target.data.contactId })
      .eq("user_id", q.agent_id);
    if (target.data.notice) patch.crm_notice = target.data.notice;

    const created = await createDeal(
      buildZohoDeal({
        title: q.title,
        stage: zohoStage(q.status),
        contactId: target.data.contactId,
        accountId: target.data.accountId,
        ownerId: target.data.ownerId,
        destination: q.destination,
        startDate: q.start_date,
        endDate: q.end_date,
        flexibleDates: q.flexible_dates,
        adults: q.adults,
        children: q.children,
        budgetPerPerson: q.budget_per_person,
        departureCity: q.departure_city,
        purpose: q.purpose,
        rooms: q.rooms,
        interests: q.interests,
        notes: q.notes,
        sourceTitle: q.source_title,
        hubUrl: `${env.appUrl.replace(/\/+$/, "")}/admin/quotes/${q.id}`,
      }),
    );
    if (!created.ok) return { ...patch, crm_sync_error: `Booking not created: ${created.message}`.slice(0, 1000) };
    dealId = created.data.id;
    // Kept at once: whatever fails after this, a retry never makes a second Booking.
    await supabase.from("hub_quote_requests").update({ zoho_deal_id: dealId, crm_synced_at: new Date().toISOString() }).eq("id", q.id);
    // The Booking was created in the stage the request had at that moment.
    await supabase.from("hub_quote_requests").update({ stage_push_pending: false }).eq("id", q.id).eq("status", q.status);
  }

  if (!q.zoho_deal_number) {
    const read = await getDeals([dealId]);
    const deal = read.ok ? read.data[0] : null;
    if (deal?.number) Object.assign(patch, { zoho_deal_number: deal.number, zoho_deal_name: deal.name || null });
    else if (!read.ok) errors.push(`Booking number not read: ${read.message}`);
  }
  if (!q.crm_tagged) {
    const tagged = await addTags("Deals", dealId, [QUOTE_TAG]);
    if (tagged.ok) patch.crm_tagged = true;
    else errors.push(`Tag not added: ${tagged.message}`);
  }
  if (!q.crm_request_note_added) {
    const note = await addNote("Deals", dealId, "Agents Hub quote request", requestNote(q, advisor));
    if (note.ok) patch.crm_request_note_added = true;
    else errors.push(`Request note not added: ${note.message}`);
  }

  // The stage, read again now: it may have changed while the steps above ran.
  const { data: now } = await supabase.from("hub_quote_requests").select("status, stage_push_pending").eq("id", q.id).single();
  if (now?.stage_push_pending) {
    const { data: proposal } = await supabase.from("hub_quote_proposals").select("total_price").eq("quote_id", q.id).order("version", { ascending: false }).limit(1).maybeSingle();
    const pushed = await updateDeal(dealId, { Stage: zohoStage(now.status as QuoteStatus), ...(proposal?.total_price != null ? { Amount: proposal.total_price } : {}) });
    // Cleared only if the stage is still the one sent: a newer change stays owed.
    if (pushed.ok) await supabase.from("hub_quote_requests").update({ stage_push_pending: false, zoho_checked_at: new Date().toISOString() }).eq("id", q.id).eq("status", now.status);
    else errors.push(`Stage not updated: ${pushed.message}`);
  }

  const { data: messages } = await supabase
    .from("hub_quote_messages")
    .select("id, body, from_staff, sender:profiles(full_name)")
    .eq("quote_id", q.id)
    .eq("kind", "message")
    .eq("crm_note_added", false)
    .order("id")
    .limit(20);
  for (const m of messages ?? []) {
    const who = m.from_staff ? `TravelXM (${m.sender?.full_name || "team"})` : advisor.full_name || advisor.email;
    const note = await addNote("Deals", dealId, `Hub message from ${who}`.slice(0, 120), m.body);
    if (!note.ok) {
      errors.push(`Message not copied: ${note.message}`);
      break;
    }
    await supabase.from("hub_quote_messages").update({ crm_note_added: true }).eq("id", m.id);
  }

  return { ...patch, crm_sync_error: errors.length ? errors.join(" | ").slice(0, 1000) : null };
}

/** Requests that still owe Zoho something: no Booking yet, a stage to send, or messages to copy. For the cron. */
export async function syncPendingQuotes(limit = 25): Promise<number> {
  if (!zohoConfigured()) return 0;
  const supabase = createServiceClient();
  const [{ data: owed }, { data: unsent }] = await Promise.all([
    supabase.from("hub_quote_requests").select("id").or("and(zoho_deal_id.is.null,crm_attempts.lt.8),stage_push_pending.eq.true").order("id").limit(limit),
    supabase.from("hub_quote_messages").select("quote_id").eq("kind", "message").eq("crm_note_added", false).order("id").limit(limit * 4),
  ]);
  const ids = [...new Set([...(owed ?? []).map((r) => r.id), ...(unsent ?? []).map((r) => r.quote_id)])].slice(0, limit);
  for (const id of ids) await syncQuote(id);
  return ids.length;
}

type Pulled = { checked: number; changed: number };

async function applyDeals(supabase: Service, quotes: Pick<Quote, "id" | "status" | "zoho_deal_id" | "zoho_deal_number" | "zoho_deal_name">[]): Promise<Pulled> {
  const out: Pulled = { checked: 0, changed: 0 };
  const byDeal = new Map(quotes.filter((q) => q.zoho_deal_id).map((q) => [q.zoho_deal_id!, q]));
  if (!byDeal.size) return out;
  const read = await getDeals([...byDeal.keys()]);
  if (!read.ok) return out;
  const checkedAt = new Date().toISOString();
  for (const deal of read.data) {
    const q = byDeal.get(deal.id);
    if (!q) continue;
    out.checked++;
    const status = statusFromZoho(deal.stage);
    if (status && isQuoteStatus(q.status) && status !== q.status) {
      const { data: changed } = await supabase.rpc("hub_quote_apply_crm_stage", { p_quote: q.id, p_status: status });
      if (changed) out.changed++;
    }
    await supabase
      .from("hub_quote_requests")
      .update({ zoho_checked_at: checkedAt, ...(deal.number && deal.number !== q.zoho_deal_number ? { zoho_deal_number: deal.number } : {}), ...(deal.name && deal.name !== q.zoho_deal_name ? { zoho_deal_name: deal.name } : {}) })
      .eq("id", q.id);
  }
  return out;
}

const PULL_FIELDS = "id, status, zoho_deal_id, zoho_deal_number, zoho_deal_name";

/**
 * Reads the stage of the Bookings from Zoho, least recently checked first, and
 * takes any the team changed there. A request whose own change is still on its
 * way to Zoho is skipped. Closed requests are still watched for 30 days, in
 * case the team reopens one in Zoho. Never throws.
 */
export async function pullQuoteStages(limit = 100): Promise<Pulled> {
  if (!zohoConfigured()) return { checked: 0, changed: 0 };
  try {
    const supabase = createServiceClient();
    const monthAgo = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const { data } = await supabase
      .from("hub_quote_requests")
      .select(PULL_FIELDS)
      .not("zoho_deal_id", "is", null)
      .eq("stage_push_pending", false)
      .or(`status.not.in.(completed,lost,cancelled),status_changed_at.gt.${monthAgo}`)
      .order("zoho_checked_at", { ascending: true, nullsFirst: true })
      .limit(Math.min(limit, 100));
    const out = await applyDeals(supabase, data ?? []);
    if (out.changed) await flushOutbox({ kind: "quote" });
    return out;
  } catch (e) {
    console.error("pullQuoteStages", e instanceof Error ? e.message : e);
    return { checked: 0, changed: 0 };
  }
}

const FRESH_MS = 2 * 60 * 1000;

/** The same for one request, when someone opens it: at most every two minutes. Never throws. */
export async function refreshQuoteFromCrm(quoteId: number): Promise<void> {
  if (!zohoConfigured()) return;
  try {
    const supabase = createServiceClient();
    const { data: q } = await supabase.from("hub_quote_requests").select(`${PULL_FIELDS}, stage_push_pending, zoho_checked_at`).eq("id", quoteId).maybeSingle();
    if (!q?.zoho_deal_id || q.stage_push_pending) return;
    if (q.zoho_checked_at && Date.now() - new Date(q.zoho_checked_at).getTime() < FRESH_MS) return;
    const out = await applyDeals(supabase, [q]);
    if (out.changed) await flushOutbox({ kind: "quote" });
  } catch (e) {
    console.error("refreshQuoteFromCrm", e instanceof Error ? e.message : e);
  }
}

/** After any change to a request: tell Zoho, then send the emails the change queued. */
export async function afterQuoteChange(quoteId: number): Promise<void> {
  await Promise.all([syncQuote(quoteId), flushOutbox({ kind: "quote" })]);
}

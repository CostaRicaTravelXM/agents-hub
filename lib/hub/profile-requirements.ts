import { INDEPENDENT_ACCOUNT, INDEPENDENT_COMPANY, companyUnanswered, type ZohoRecord } from "@/lib/zoho/fields";

/**
 * The advisor profile: its questions, what makes it complete, and how each
 * answer maps to Zoho CRM. Pure, so the form, the server action, the CRM sync
 * and the tests all read the same definition.
 *
 * The questions are the ones on the Zoho "TravelXM Agent Profile" form this replaces.
 */

export const PARTNER_TYPES = [
  "Travel Agent under host agency",
  "Independent Travel Agent",
  "Host Agency",
  "Consortium",
  "Supplier",
  "Other",
] as const;

/** A host agency registering as itself: it is not asked which host agency it belongs to. */
export const HOST_AGENCY_TYPE = "Host Agency";

export const AGENCY_MODELS = ["Homebased", "Storefront"] as const;

export const CONSORTIA = [
  "Virtuoso",
  "Signature Travel Network",
  "Ensemble Travel Group",
  "Travel Leaders Network",
  "Avoya Travel",
  "Fora Travel",
  "Gifted Travel Network",
  "Nexion",
  "Cruise Planners",
  "Outside Agents",
  "American Express Travel",
  "Travel Planners International (TPI)",
  "Protravel International",
  "Dream Vacations",
  "KHM Travel Group",
  "Travel Edge",
  "Travel Experts Network",
  "Independent Travel Group",
] as const;

/** The consortium list's last option: the advisor then types the name. */
export const OTHER = "Other";

export const ANSWER_KEYS = [
  "partner_type",
  "company",
  "job_title",
  "phone",
  "mobile",
  "agency_model",
  "host_affiliated",
  "host_agency",
  "host_agency_id",
  "consortium_affiliated",
  "consortium",
  "iata",
  "true_number",
  "clia",
  "arc",
  "seller_license_required",
  "license_number",
  "website",
  "linkedin",
  "cr_sales",
] as const;
export type AnswerKey = (typeof ANSWER_KEYS)[number];
export type ProfileAnswers = Partial<Record<AnswerKey, string>>;

export const ANSWER_LABELS: Record<AnswerKey, string> = {
  partner_type: "Partner entity type",
  company: "Company name",
  job_title: "Job title",
  phone: "Phone",
  mobile: "Mobile",
  agency_model: "Homebased or storefront",
  host_affiliated: "Affiliated to a host agency",
  host_agency: "Host agency",
  host_agency_id: "Host agency (CRM account)",
  consortium_affiliated: "Affiliated to a consortium",
  consortium: "Consortium",
  iata: "IATA number",
  true_number: "TRUE number",
  clia: "CLIA number",
  arc: "ARC number",
  seller_license_required: "State requires a seller of travel licence",
  license_number: "Seller of travel licence number",
  website: "Website or social link",
  linkedin: "LinkedIn",
  cr_sales: "Costa Rica sales per year",
};

/** Keeps known keys with a non-empty value, trimmed. */
export function cleanAnswers(input: Record<string, unknown> | null | undefined): ProfileAnswers {
  const out: ProfileAnswers = {};
  for (const key of ANSWER_KEYS) {
    const v = input?.[key];
    if (typeof v === "string" && v.trim()) out[key] = v.trim();
  }
  return out;
}

const yes = (v: string | undefined) => v === "yes";

/**
 * The required answers still missing, in form order. A follow-up question is
 * only required once its yes/no question says yes.
 *
 * `fromCrm`: deciding whether a Zoho record is already complete. Zoho has no
 * field for homebased/storefront, so it is not asked of a record there;
 * otherwise every advisor Zoho knows would be sent to the form for one question.
 */
export function missingAnswers(a: ProfileAnswers, opts: { fromCrm?: boolean } = {}): AnswerKey[] {
  const missing: AnswerKey[] = [];
  const need = (key: AnswerKey) => {
    if (!a[key]) missing.push(key);
  };
  need("partner_type");
  need("company");
  need("phone");
  if (!opts.fromCrm) need("agency_model");
  if (a.partner_type !== HOST_AGENCY_TYPE) {
    need("host_affiliated");
    if (yes(a.host_affiliated)) need("host_agency");
  }
  need("consortium_affiliated");
  if (yes(a.consortium_affiliated)) need("consortium");
  need("seller_license_required");
  if (yes(a.seller_license_required)) need("license_number");
  return missing;
}

/**
 * The answers with every follow-up matching its question: a host agency,
 * consortium or licence number is kept only while its yes/no answer is not "no",
 * the agency's Zoho id only with an agency name, and a host agency (the partner
 * type) has no host agency of its own. The database applies the same rule when
 * the profile is completed (complete_agent_profile); this copy also cleans rows
 * saved before that rule existed, so stale answers never reach Zoho.
 */
export function tidyAnswers(a: ProfileAnswers): ProfileAnswers {
  const out: ProfileAnswers = {};
  for (const key of ANSWER_KEYS) if (a[key]) out[key] = a[key];
  if (out.partner_type === HOST_AGENCY_TYPE) {
    delete out.host_affiliated;
    delete out.host_agency;
  }
  if (out.host_affiliated === "no") delete out.host_agency;
  if (!out.host_agency) delete out.host_agency_id;
  if (out.consortium_affiliated === "no") delete out.consortium;
  if (out.seller_license_required === "no") delete out.license_number;
  return out;
}

/**
 * What a submitted form still lacks. `known` is what Zoho already answers.
 * `asked` is given only when Zoho could not be read at that moment: then just
 * the questions the form showed can be demanded, since the others were left out
 * because Zoho had them.
 */
export function missingForSubmission(typed: ProfileAnswers, known: ProfileAnswers, asked: readonly string[] | null): AnswerKey[] {
  const missing = missingAnswers(tidyAnswers({ ...known, ...typed }));
  return asked ? missing.filter((k) => asked.includes(k)) : missing;
}

/**
 * One phone rule for the profile page and the completion form. Returns the
 * message to show, or null when the number is fine.
 */
export function phoneError(value: string): string | null {
  const v = value.trim();
  if (!/^[+()\d\s.-]*$/.test(v)) return "Use digits, spaces and + only";
  const digits = v.replace(/\D/g, "").length;
  if (digits < 7 || digits > 15 || v.length > 30) return "Enter the full number with the country code, like +1 305 555 0100";
  return null;
}

/**
 * The questions the form shows: everything when Zoho knows nothing, otherwise
 * only what is missing. A yes/no question brings its follow-up with it, since
 * the answer decides whether the follow-up applies. Optional questions are
 * asked only when Zoho has no value for them.
 */
export function questionsToAsk(known: ProfileAnswers): AnswerKey[] {
  const followUp: Partial<Record<AnswerKey, AnswerKey>> = {
    host_affiliated: "host_agency",
    consortium_affiliated: "consortium",
    seller_license_required: "license_number",
  };
  const ask = new Set<AnswerKey>(missingAnswers(known));
  for (const [q, f] of Object.entries(followUp) as [AnswerKey, AnswerKey][]) if (ask.has(q)) ask.add(f);
  for (const key of ["job_title", "mobile", "iata", "true_number", "clia", "arc", "website", "linkedin", "cr_sales"] as const) {
    if (!known[key]) ask.add(key);
  }
  return ANSWER_KEYS.filter((k) => ask.has(k) && k !== "host_agency_id");
}

/**
 * A web address the way Zoho's website fields accept it, or null. People type
 * "linkedin.com/in/me" or just their name: the first is fixed, the second refused.
 * (A name in the LinkedIn box is what lost most leads on the old form.)
 */
export function normalizeUrl(input: string): string | null {
  const v = input.trim();
  if (!v || /[\s@]/.test(v)) return null;
  const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(u.hostname)) return null;
    return u.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ Zoho CRM */

type Module = "Leads" | "Contacts";

/** Every field read to learn what Zoho already knows about an advisor. */
export const CRM_PROFILE_FIELDS: Record<Module, readonly string[]> = {
  Leads: [
    "Layout", "Lead_Status", "Company", "Designation", "Phone", "Mobile", "Partner_Type",
    "Are_you_affliate_to_any_Host_Agency_Name", "Are_you_affiliate_to_any_Host_Agency_Name", "Host_Agency_Name", "Host_Agency_Name1", "Name_of_Host_Agency",
    "Are_you_affliate_to_any_Consortium", "Are_you_affiliate_to_any_Consortium", "Name_of_the_Consortium",
    "IATA_Number", "TRUE_Number", "CLIA_Number", "ARC_Number",
    "Are_you_required_to_have_a_travel_agent_license", "License_requirement_status", "License_number", "Seller_of_Travel_CST_Number",
    "CA_Travel_License_Number", "WA_Travel_License_Number", "FL_Travel_License_Number", "HI_Travel_License_Number",
    "Website", "LinkedIn_URL",
  ],
  Contacts: [
    "Account_Name", "Title", "Phone", "Mobile", "Partner_Type",
    "Are_you_affliate_to_any_Host_Agency_Name", "Host_Agency_Name_Contact", "Host_Agency_Name_Zforms",
    "Are_you_affliate_to_any_Consortium", "Name_of_Consortium",
    "IATA_Number", "TRUE_Number", "CLIA_Number", "ARC_Number",
    "Are_you_required_to_have_a_travel_agent_license",
    "CA_Travel_License_Number", "WA_Travel_License_Number", "FL_Travel_License_Number", "HI_Travel_License_Number",
    "Website", "LinkedIn_URL",
  ],
};

function str(v: unknown): string {
  if (typeof v === "string") return v.trim() === "-None-" ? "" : v.trim();
  if (Array.isArray(v)) return v.map(str).filter(Boolean).join(", ");
  // A lookup comes back as { id, name }.
  if (v && typeof v === "object" && "name" in v) return str((v as { name?: unknown }).name);
  return "";
}

function yesNo(...values: unknown[]): string {
  for (const v of values) {
    if (v === true) return "yes";
    const s = str(v).toLowerCase();
    if (s === "yes" || s === "no") return s;
    // An unticked checkbox says nothing: Zoho stores false for "never asked" too.
  }
  return "";
}

function first(...values: unknown[]): string {
  for (const v of values) {
    const s = str(v);
    if (s && s.toLowerCase() !== "other") return s;
  }
  return "";
}

/** What the Hub profile says about working alone. Decides whether a Zoho Company "Independent" is a real answer. */
export type HubSide = { independent: boolean };

/**
 * What a Zoho Lead or Contact already answers. The Company the Hub writes for a
 * blank agency is not an answer, so the form still asks for it.
 */
export function answersFromCrm(module: Module, r: ZohoRecord, hub?: HubSide): ProfileAnswers {
  const lead = module === "Leads";
  const company = lead ? str(r.Company) : str(r.Account_Name);
  return cleanAnswers({
    partner_type: str(r.Partner_Type),
    company: companyUnanswered(company, lead ? hub?.independent : undefined) ? "" : company,
    job_title: lead ? str(r.Designation) : str(r.Title),
    phone: str(r.Phone),
    mobile: str(r.Mobile),
    host_affiliated: yesNo(r.Are_you_affliate_to_any_Host_Agency_Name, r.Are_you_affiliate_to_any_Host_Agency_Name),
    host_agency: lead ? first(r.Host_Agency_Name, r.Name_of_Host_Agency, r.Host_Agency_Name1) : first(r.Host_Agency_Name_Contact, r.Host_Agency_Name_Zforms),
    consortium_affiliated: yesNo(r.Are_you_affliate_to_any_Consortium, r.Are_you_affiliate_to_any_Consortium),
    consortium: lead ? first(r.Name_of_the_Consortium) : first(r.Name_of_Consortium),
    iata: str(r.IATA_Number),
    true_number: str(r.TRUE_Number),
    clia: str(r.CLIA_Number),
    arc: str(r.ARC_Number),
    seller_license_required: yesNo(r.Are_you_required_to_have_a_travel_agent_license, r.License_requirement_status),
    license_number: first(r.License_number, r.Seller_of_Travel_CST_Number, r.CA_Travel_License_Number, r.FL_Travel_License_Number, r.WA_Travel_License_Number, r.HI_Travel_License_Number),
    website: str(r.Website),
    linkedin: str(r.LinkedIn_URL),
  });
}

const YES_NO = { yes: "Yes", no: "No" } as const;

/**
 * The update for an advisor's Zoho record: each answer goes only into a field
 * that is empty there, so nothing TravelXM staff or the advisor set earlier is
 * overwritten. `hostAccountId` links the host agency Account when there is one.
 */
export function crmUpdateFromAnswers(module: Module, existing: ZohoRecord, a: ProfileAnswers, hostAccountId?: string | null, hub?: HubSide): ZohoRecord {
  const lead = module === "Leads";
  const out: ZohoRecord = {};
  const fill = (field: string, value: unknown) => {
    if (value === undefined || value === null || value === "") return;
    if (!str(existing[field]) && existing[field] !== true) out[field] = value;
  };
  fill("Partner_Type", a.partner_type);
  // The placeholder the Hub wrote for a blank agency counts as empty: the real name replaces it.
  if (lead && a.company && companyUnanswered(str(existing.Company), hub?.independent) && str(existing.Company).toLowerCase() !== a.company.toLowerCase()) out.Company = a.company;
  fill(lead ? "Designation" : "Title", a.job_title?.slice(0, 100));
  fill("Phone", a.phone);
  fill("Mobile", a.mobile);
  fill("Are_you_affliate_to_any_Host_Agency_Name", a.host_affiliated && YES_NO[a.host_affiliated as "yes" | "no"]);
  if (a.host_affiliated === "yes") {
    if (hostAccountId) fill(lead ? "Host_Agency_Name" : "Host_Agency_Name_Contact", { id: hostAccountId });
    if (lead) fill("Name_of_Host_Agency", a.host_agency);
  }
  fill("Are_you_affliate_to_any_Consortium", a.consortium_affiliated && YES_NO[a.consortium_affiliated as "yes" | "no"]);
  if (a.consortium_affiliated === "yes" && a.consortium) {
    if (lead) fill("Name_of_the_Consortium", a.consortium);
    // On Contacts this is a pick list: a name outside it stays in the note.
    else if ((CONSORTIA as readonly string[]).includes(a.consortium)) fill("Name_of_Consortium", [a.consortium]);
  }
  fill("IATA_Number", a.iata);
  fill("TRUE_Number", a.true_number);
  fill("CLIA_Number", a.clia);
  fill("ARC_Number", a.arc);
  fill("Are_you_required_to_have_a_travel_agent_license", a.seller_license_required && YES_NO[a.seller_license_required as "yes" | "no"]);
  if (lead && a.seller_license_required === "yes") fill("License_number", a.license_number);
  fill("Website", a.website);
  fill("LinkedIn_URL", a.linkedin);
  return out;
}

/**
 * The answers as the note left on the Zoho record: the full copy, including what has no field there.
 * `extra`: lines for answers kept outside the profile (the two sign-up questions, lib/hub/intake.ts).
 */
export function answersNote(a: ProfileAnswers, when = new Date(), extra: readonly string[] = []): string {
  const lines = [`Profile completed in the Agents Hub on ${when.toISOString().slice(0, 10)}.`, ""];
  for (const key of ANSWER_KEYS) {
    if (key === "host_agency_id" || !a[key]) continue;
    const v = a[key]!;
    lines.push(`${ANSWER_LABELS[key]}: ${v === "yes" ? "Yes" : v === "no" ? "No" : v}`);
  }
  lines.push(...extra);
  return lines.join("\n");
}

/* ------------------------------------------------------------------ edits on the profile page */

/** The Hub profile details that have a place on a Zoho Lead or Contact. */
export type HubDetails = {
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  is_independent: boolean;
  job_title: string | null;
  phone: string | null;
};

/** Read from Zoho before an edit made on the profile page is passed on. */
export const PROFILE_EDIT_FIELDS: Record<Module, readonly string[]> = {
  Leads: ["First_Name", "Last_Name", "Company", "Designation", "Phone", "Are_you_affliate_to_any_Host_Agency_Name", "Host_Agency_Name", "Host_Agency_Name1", "Name_of_Host_Agency"],
  Contacts: ["First_Name", "Last_Name", "Account_Name", "Title", "Phone", "Are_you_affliate_to_any_Host_Agency_Name", "Host_Agency_Name_Contact", "Host_Agency_Name_Zforms"],
};

const digitsOf = (v: string) => v.replace(/\D/g, "");

/**
 * What an edit on the profile page means for the advisor's Zoho record.
 *
 * - `fill`: Hub values for fields Zoho has empty (the company placeholder counts as empty).
 * - `differences`: "Field: Zoho value → Hub value" for each detail changed in this
 *   save that Zoho holds differently. Zoho is not changed for these: the team
 *   decides. Details the advisor did not touch are not listed again on every save.
 */
export function profileEditChanges(module: Module, record: ZohoRecord, before: HubDetails, after: HubDetails): { fill: ZohoRecord; differences: string[] } {
  const lead = module === "Leads";
  const company = (d: HubDetails) => (d.is_independent ? INDEPENDENT_COMPANY : (d.company ?? "").trim());
  const text = (v: string | null) => (v ?? "").trim();
  const rows: { label: string; field: string; now: string; was: string; phone?: boolean; company?: boolean }[] = [
    { label: "First name", field: "First_Name", now: text(after.first_name), was: text(before.first_name) },
    { label: "Last name", field: "Last_Name", now: text(after.last_name), was: text(before.last_name) },
    { label: "Company", field: lead ? "Company" : "Account_Name", now: company(after), was: company(before), company: true },
    { label: "Job title", field: lead ? "Designation" : "Title", now: text(after.job_title).slice(0, 100), was: text(before.job_title).slice(0, 100) },
    { label: "Phone", field: "Phone", now: text(after.phone), was: text(before.phone), phone: true },
  ];
  const same = (a: string, b: string, phone?: boolean) => (phone ? digitsOf(a) === digitsOf(b) : a.toLowerCase() === b.toLowerCase());
  const fill: ZohoRecord = {};
  const differences: string[] = [];
  for (const row of rows) {
    if (!row.now) continue;
    const inZoho = str(record[row.field]);
    const empty = row.company ? companyUnanswered(inZoho, lead ? after.is_independent : undefined) : !inZoho;
    if (same(inZoho, row.now, row.phone)) continue;
    if (empty) {
      // A Contact's company is its Account: that link is the team's to set.
      if (!(row.company && !lead)) fill[row.field] = row.now;
      continue;
    }
    // Independent advisors sit under the shared Account: the same answer in Zoho's words.
    if (row.company && after.is_independent && inZoho.toLowerCase() === INDEPENDENT_ACCOUNT.toLowerCase()) continue;
    if (!same(row.was, row.now, row.phone)) differences.push(`${row.label}: ${inZoho} → ${row.now}`);
  }
  return { fill, differences };
}

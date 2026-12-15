import type { ZohoRecord } from "@/lib/zoho/fields";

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
  need("host_affiliated");
  if (yes(a.host_affiliated)) need("host_agency");
  need("consortium_affiliated");
  if (yes(a.consortium_affiliated)) need("consortium");
  need("seller_license_required");
  if (yes(a.seller_license_required)) need("license_number");
  return missing;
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

/** What a Zoho Lead or Contact already answers. */
export function answersFromCrm(module: Module, r: ZohoRecord): ProfileAnswers {
  const lead = module === "Leads";
  return cleanAnswers({
    partner_type: str(r.Partner_Type),
    company: lead ? str(r.Company) : str(r.Account_Name),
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
export function crmUpdateFromAnswers(module: Module, existing: ZohoRecord, a: ProfileAnswers, hostAccountId?: string | null): ZohoRecord {
  const lead = module === "Leads";
  const out: ZohoRecord = {};
  const fill = (field: string, value: unknown) => {
    if (value === undefined || value === null || value === "") return;
    if (!str(existing[field]) && existing[field] !== true) out[field] = value;
  };
  fill("Partner_Type", a.partner_type);
  if (lead) fill("Company", a.company);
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

/** The answers as the note left on the Zoho record: the full copy, including what has no field there. */
export function answersNote(a: ProfileAnswers, when = new Date()): string {
  const lines = [`Profile completed in the Agents Hub on ${when.toISOString().slice(0, 10)}.`, ""];
  for (const key of ANSWER_KEYS) {
    if (key === "host_agency_id" || !a[key]) continue;
    const v = a[key]!;
    lines.push(`${ANSWER_LABELS[key]}: ${v === "yes" ? "Yes" : v === "no" ? "No" : v}`);
  }
  return lines.join("\n");
}

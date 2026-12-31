import { HOST_ANSWER_LABEL, SOLD_LABEL, isHostAnswer, isSoldAnswer } from "@/lib/hub/intake";
import { ANSWER_LABELS, answersFromCrm, cleanAnswers, tidyAnswers, type ProfileAnswers } from "@/lib/hub/profile-requirements";
import type { ZohoModule, ZohoRecord } from "@/lib/zoho/fields";

/**
 * Everything TravelXM knows about one agent, from the Hub and from their Zoho record,
 * under one set of names. The agent's page in Admin and the Excel of a report both
 * read it, so they always say the same. Pure.
 */
export type CrmRecord = { module: ZohoModule; id: string; record: ZohoRecord };

export type AgentInfo = {
  profile: { company: string | null; country: string | null; phone: string | null; job_title: string | null; is_independent: boolean };
  /** The answers of "Complete your profile". */
  answers: unknown;
  intake: { books_through_host: string | null; host_agency: string | null; sold_costa_rica: string | null; has_client_now: boolean | null } | null;
  crm: CrmRecord | null;
};

export const FACT_GROUPS = ["Contact", "How they work", "Numbers and licences", "Zoho"] as const;
type Group = (typeof FACT_GROUPS)[number];

const A = ANSWER_LABELS;
/** Every fact, in the order it is shown, with the width of its Excel column. */
export const FACTS = [
  { key: "phone", label: A.phone, group: "Contact", width: 20 },
  { key: "mobile", label: A.mobile, group: "Contact", width: 20 },
  { key: "other_email", label: "Other email", group: "Contact", width: 30 },
  { key: "street", label: "Address", group: "Contact", width: 30 },
  { key: "city", label: "City", group: "Contact", width: 20 },
  { key: "state", label: "State", group: "Contact", width: 16 },
  { key: "zip", label: "Zip code", group: "Contact", width: 12 },
  { key: "country", label: "Country", group: "Contact", width: 18 },
  { key: "website", label: A.website, group: "Contact", width: 32 },
  { key: "linkedin", label: A.linkedin, group: "Contact", width: 32 },
  { key: "partner_type", label: "Works as", group: "How they work", width: 32 },
  { key: "company", label: "Company or agency", group: "How they work", width: 30 },
  { key: "host_affiliated", label: "Books through a host agency", group: "How they work", width: 26 },
  { key: "host_agency", label: A.host_agency, group: "How they work", width: 30 },
  { key: "job_title", label: A.job_title, group: "How they work", width: 22 },
  { key: "agency_model", label: A.agency_model, group: "How they work", width: 24 },
  { key: "consortium_affiliated", label: "In a consortium", group: "How they work", width: 18 },
  { key: "consortium", label: A.consortium, group: "How they work", width: 26 },
  { key: "cr_sales", label: A.cr_sales, group: "How they work", width: 26 },
  { key: "sold", label: "Sold Costa Rica before", group: "How they work", width: 24 },
  { key: "client", label: "Has a client now", group: "How they work", width: 18 },
  { key: "iata", label: A.iata, group: "Numbers and licences", width: 16 },
  { key: "true_number", label: A.true_number, group: "Numbers and licences", width: 16 },
  { key: "clia", label: A.clia, group: "Numbers and licences", width: 16 },
  { key: "arc", label: A.arc, group: "Numbers and licences", width: 16 },
  { key: "seller_license_required", label: "Needs a seller of travel licence", group: "Numbers and licences", width: 28 },
  { key: "license_number", label: A.license_number, group: "Numbers and licences", width: 30 },
  { key: "zoho_kind", label: "Record", group: "Zoho", width: 12 },
  { key: "zoho_status", label: "Lead status", group: "Zoho", width: 20 },
  { key: "zoho_source", label: "Lead source", group: "Zoho", width: 20 },
  { key: "zoho_owner", label: "Owner", group: "Zoho", width: 22 },
  { key: "zoho_created", label: "Added on", group: "Zoho", width: 14 },
] as const satisfies readonly { key: string; label: string; group: Group; width: number }[];

type FactKey = (typeof FACTS)[number]["key"];
type Values = Partial<Record<FactKey, string>>;
/** `inZoho`: what Zoho says, only when it is not the same as `value`. */
export type Fact = { key: FactKey; label: string; group: Group; value: string; inZoho: string | null };

/** A Zoho value as words. Empty for what says nothing: no value, an unticked box, a table inside the record. */
export function crmText(v: unknown): string {
  if (typeof v === "string") {
    const s = v.trim();
    if (s === "-None-") return "";
    return /^\d{4}-\d{2}-\d{2}T/.test(s) ? s.slice(0, 10) : s;
  }
  if (typeof v === "number") return String(v);
  if (v === true) return "Yes";
  if (Array.isArray(v)) return v.map(crmText).filter(Boolean).join(", ");
  if (v && typeof v === "object" && "name" in v) return crmText((v as { name?: unknown }).name);
  return "";
}

/** Zoho's own bookkeeping, which says nothing about the agent. */
const INTERNAL = new Set(["id", "Layout", "Record_Image", "Locked__s", "Email_Opt_Out", "Unsubscribed_Mode", "Unsubscribed_Time"]);

/** Every filled field of a Zoho record: its name in plain words and its value. */
export function crmFields(record: ZohoRecord): [string, string][] {
  return Object.entries(record)
    .filter(([name]) => !name.startsWith("$") && !INTERNAL.has(name))
    .map(([name, v]): [string, string] => [name.replace(/__s$/, "").replace(/_+/g, " ").trim(), crmText(v)])
    .filter(([, v]) => v)
    .sort(([a], [b]) => a.localeCompare(b, "en"));
}

const said = (a: ProfileAnswers): Values => {
  const words = (v?: string) => (v === "yes" ? "Yes" : v === "no" ? "No" : v);
  return { ...a, host_affiliated: words(a.host_affiliated), consortium_affiliated: words(a.consortium_affiliated), seller_license_required: words(a.seller_license_required) };
};

function fromHub({ profile: p, intake, answers }: AgentInfo): Values {
  const a = tidyAnswers(cleanAnswers(answers as Record<string, unknown> | null));
  const host = intake?.books_through_host;
  return {
    ...said(a),
    // The profile page is where these are kept up to date after the form was sent.
    phone: p.phone ?? a.phone,
    job_title: p.job_title ?? a.job_title,
    company: p.company ?? (p.is_independent ? undefined : a.company),
    country: p.country ?? undefined,
    host_affiliated: said(a).host_affiliated ?? (isHostAnswer(host) ? HOST_ANSWER_LABEL[host] : undefined),
    host_agency: a.host_agency ?? (a.host_affiliated === "no" ? undefined : (intake?.host_agency ?? undefined)),
    sold: isSoldAnswer(intake?.sold_costa_rica) ? SOLD_LABEL[intake.sold_costa_rica] : undefined,
    client: intake?.has_client_now == null ? undefined : intake.has_client_now ? "Yes" : "Not yet",
  };
}

function fromZoho({ crm, profile }: AgentInfo): Values {
  if (!crm) return {};
  const { module: zohoModule, record: r } = crm;
  const at = (field: string) => crmText(r[zohoModule === "Contacts" ? `Mailing_${field}` : field === "Zip" ? "Zip_Code" : field]);
  return {
    ...said(answersFromCrm(zohoModule, r, { independent: profile.is_independent })),
    other_email: crmText(r.Secondary_Email),
    street: at("Street"),
    city: at("City"),
    state: at("State"),
    zip: at("Zip"),
    country: at("Country"),
    zoho_kind: zohoModule === "Contacts" ? "Contact" : "Lead",
    zoho_status: crmText(r.Lead_Status),
    zoho_source: crmText(r.Lead_Source),
    zoho_owner: crmText(r.Owner),
    zoho_created: crmText(r.Created_Time),
  };
}

/** "Works as" for an agent who was never asked in those words. */
function worksAs({ profile, intake }: AgentInfo): string {
  if (profile.is_independent) return "Independent Travel Agent";
  if (intake?.books_through_host === "yes") return "Travel Agent under host agency";
  return profile.company ? "Has a travel agency" : "";
}

const digits = (v: string) => v.replace(/\D/g, "");
const same = (key: FactKey, a: string, b: string) => (key === "phone" || key === "mobile" ? digits(a) === digits(b) : a.toLowerCase() === b.toLowerCase());

/** Every fact about an agent. What the agent told the Hub comes first; Zoho fills the gaps. */
export function agentFacts(info: AgentInfo): Fact[] {
  const hub = fromHub(info);
  const zoho = fromZoho(info);
  return FACTS.map(({ key, label, group }) => {
    const inZoho = zoho[key]?.trim() ?? "";
    const value = hub[key]?.trim() || inZoho || (key === "partner_type" ? worksAs(info) : "");
    return { key, label, group, value, inZoho: inZoho && !same(key, inZoho, value) ? inZoho : null };
  });
}

/** The short card of an agent's page: a mobile stands in when it is the only number known. */
export function cardRows(info: AgentInfo): [string, string][] {
  const v = Object.fromEntries(agentFacts(info).map((f) => [f.key, f.value])) as Record<FactKey, string>;
  return [
    ["Agency", info.profile.is_independent ? "Independent agent" : v.company],
    v.mobile && !v.phone ? [A.mobile, v.mobile] : [A.phone, v.phone],
    ["Country", v.country],
  ];
}

/**
 * Every Zoho CRM name the Hub relies on, in one place. Pure, so it can be unit tested.
 *
 * The standard Lead fields below exist in every Zoho CRM. The custom ones are
 * null until someone confirms their API name in Zoho (Setup > Developer Hub >
 * APIs > API names): a null field is simply not sent, and the same information
 * still reaches the record as a tag.
 */
export const ZOHO_FIELDS = {
  firstName: "First_Name",
  lastName: "Last_Name",
  email: "Email",
  /** Mandatory on Leads. Independent advisors get INDEPENDENT_COMPANY. */
  company: "Company",
  phone: "Phone",
  leadSource: "Lead_Source",
  /** Custom, to confirm: single line or picklist holding "agency_agent" / "independent". */
  partnerType: null as string | null,
  /** Custom, to confirm: where the advisor came from (email, whatsapp, instagram…). */
  channel: null as string | null,
} as const;

export const INDEPENDENT_COMPANY = "Independent";

export const LEAD_SOURCES = {
  agentsHub: "Agents Hub",
  thanksgiving: "Thanksgiving 2026",
} as const;

export type ZohoModule = "Leads" | "Contacts";
export type ZohoRecord = Record<string, unknown>;

export type LeadInput = {
  firstName: string;
  lastName: string;
  email: string;
  agency: string;
  phone: string;
  independent: boolean;
  leadSource: string;
  channel?: string | null;
};

/** A Zoho Lead from our values. Empty optional values are left out. */
export function buildZohoLead(input: LeadInput): ZohoRecord {
  const f = ZOHO_FIELDS;
  const record: ZohoRecord = {
    [f.email]: input.email.trim().toLowerCase(),
    // Zoho refuses a Lead without a last name.
    [f.lastName]: input.lastName.trim() || input.firstName.trim() || "Advisor",
    [f.company]: input.independent ? INDEPENDENT_COMPANY : input.agency.trim() || INDEPENDENT_COMPANY,
    [f.leadSource]: input.leadSource,
  };
  if (input.firstName.trim()) record[f.firstName] = input.firstName.trim();
  if (input.phone.trim()) record[f.phone] = input.phone.trim();
  if (f.partnerType) record[f.partnerType] = input.independent ? "independent" : "agency_agent";
  if (f.channel && input.channel) record[f.channel] = input.channel;
  return record;
}

/**
 * The advisor profile ("Complete your profile") in Zoho CRM. API names read from
 * this CRM's field list on 2026-12-15. Zoho silently drops a field that is not on
 * the record's layout, so sending one a layout lacks is harmless.
 */
export const ZOHO_LAYOUTS = {
  /** Leads "Direct": the layout a Lead gets when none is named. It has no profile fields. */
  leadsStandard: "5529592000000091055",
  /** Leads "Travel Agents": partner type, host agency, accreditation numbers. */
  leadsTravelAgents: "5529592000010942001",
  /** Accounts "Travel Agents": partner type and account status. */
  accountsTravelAgents: "5529592000020753026",
} as const;

export const PROFILE_TAG = "Hub profile completed";
/** A Lead further along the pipeline than these is not moved back to Verified. */
export const LEAD_STATUS_VERIFIED = "Verified";
export const LEAD_STATUSES_BEFORE_VERIFIED = ["", "-None-", "New", "Not Contacted", "Verification Pending"];

export const HOST_AGENCY_ACCOUNT = { field: "Partner_Type", value: "Host Agency", status: "Pending Verification" } as const;

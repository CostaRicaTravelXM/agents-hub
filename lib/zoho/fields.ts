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
/** Modules a note or a tag can be written on. */
export type ZohoNoteModule = ZohoModule | "Deals";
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

/**
 * "Partner Entity Type" is mandatory on the Accounts layout the Hub writes to
 * (Zoho refuses the Account without it). An advisor's own agency gets the type
 * the team gives such Accounts by hand: under a host agency, or independent.
 */
export const ADVISOR_ACCOUNT = { field: "Partner_Type", underHost: "Travel Agent under host agency", independent: "Independent Travel Agent" } as const;
/** The yes/no "affiliated to a host agency" field, on Leads and Contacts alike. */
export const HOST_AFFILIATED_FIELD = "Are_you_affliate_to_any_Host_Agency_Name";

/* ------------------------------------------------------------------ Bookings (the Deals module) */

/** Written on every Booking that came from a Hub quote request. */
export const QUOTE_TAG = "Agents Hub";
/** The Bookings "Source" picklist (API name Origin): "From Form" or "Manually". */
export const DEAL_ORIGIN_FORM = "From Form";
/** The Account advisors with no agency of their own are filed under. */
export const INDEPENDENT_ACCOUNT = "Independent Travel Consultant";

const DEAL_PURPOSES = new Set([
  "Destination Wedding", "Bucket-list Trip", "Honeymoon", "Vow Renewal", "Anniversary", "Wellness Retreat", "Birthday Celebration",
  "Bachelor Party", "Bachelorette Party", "Girls\u0027 Getaway", "Guys\u0027 Trip", "Graduation Trip", "Sorority Trip", "Fraternity Trip", "Other",
]);

/** The picklists run 0/1 to 9 and then "10+". */
const upTo9 = (n: number) => (n >= 10 ? "10+" : String(n));

export type DealInput = {
  title: string;
  stage: string;
  contactId: string;
  accountId: string | null;
  ownerId?: string | null;
  destination: string;
  startDate: string | null;
  endDate: string | null;
  flexibleDates: boolean;
  adults: number;
  children: number;
  budgetPerPerson: number | null;
  departureCity: string | null;
  purpose: string | null;
  rooms: number | null;
  interests: string | null;
  notes: string | null;
  sourceTitle: string | null;
  hubUrl: string;
};

/**
 * A Booking from a quote request. API names read from this CRM on 2026-12-16.
 * The name goes without a number: a rule in Zoho puts "Booking-0000" in front.
 */
export function buildZohoDeal(q: DealInput): ZohoRecord {
  const costaRica = /^costa rica$/i.test(q.destination.trim());
  const description = [
    "Requested in the TravelXM Agents Hub.",
    q.sourceTitle ? `From the page: ${q.sourceTitle}` : null,
    q.flexibleDates ? "Dates are flexible." : null,
    !q.startDate ? "No dates chosen yet." : null,
    q.rooms && q.rooms > 5 ? `Rooms: ${q.rooms}` : null,
    q.notes ? `\n${q.notes}` : null,
    `\nConversation: ${q.hubUrl}`,
  ].filter(Boolean).join("\n");
  const record: ZohoRecord = {
    Deal_Name: q.title.trim().slice(0, 110),
    Stage: q.stage,
    Contact_Name: { id: q.contactId },
    Origin: DEAL_ORIGIN_FORM,
    Destination_Country: costaRica ? "Costa Rica" : "Other",
    Number_of_Travelers: upTo9(q.adults + q.children),
    Number_of_Travelers_under_14: upTo9(q.children),
    Description: description.slice(0, 30000),
  };
  if (q.accountId) record.Account_Name = { id: q.accountId };
  if (q.ownerId) record.Owner = { id: q.ownerId };
  if (!costaRica) record.Other_Destination_Country = q.destination.trim().slice(0, 100);
  if (q.startDate) record.Check_in = q.startDate;
  if (q.endDate) record.Check_out = q.endDate;
  if (q.budgetPerPerson != null) record.Budget_per_person = q.budgetPerPerson;
  if (q.departureCity) record.Departure_City = q.departureCity.slice(0, 100);
  if (q.purpose) {
    if (DEAL_PURPOSES.has(q.purpose)) record.Purpose = q.purpose;
    else {
      record.Purpose = "Other";
      record.Other_Trip_Purpose = q.purpose.slice(0, 100);
    }
  }
  if (q.rooms && q.rooms >= 1 && q.rooms <= 5) record.Number_of_rooms_h = String(q.rooms);
  if (q.interests) record.Other_excursions = q.interests.slice(0, 2000);
  return record;
}

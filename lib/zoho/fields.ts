/**
 * Every Zoho CRM name the Hub relies on, in one place. Pure, so it can be unit tested.
 *
 * The standard Lead fields below exist in every Zoho CRM.
 */
export const ZOHO_FIELDS = {
  firstName: "First_Name",
  lastName: "Last_Name",
  email: "Email",
  /** Mandatory on Leads. Independent advisors get INDEPENDENT_COMPANY, a blank agency PLACEHOLDER_COMPANY. */
  company: "Company",
  phone: "Phone",
  leadSource: "Lead_Source",
} as const;

/**
 * WHERE TO WIRE THE NEW ZOHO FIELDS (not wired yet).
 *
 * The Hub now asks three things at sign-up that Zoho has no confirmed field for.
 * The owner approved new optional fields in principle; their API names and types
 * are not known, so every entry is null and NOTHING here is written to Zoho.
 * The answers are stored in the Hub (public.hub_advisor_intake) and, for the two
 * questions, as plain lines in the "Agents Hub profile" note the Hub already adds.
 *
 * To wire one: put its API name here (Setup > Developer Hub > APIs > API names,
 * for Leads and for Contacts), then send it where the Lead is built
 * (buildZohoLead below, for sign-up) or in crmUpdateFromAnswers
 * (lib/hub/profile-requirements.ts, for the completed profile). Values the Hub
 * holds: books_through_host "yes" | "no" | "not_sure"; sold_costa_rica
 * "never" | "few" | "regularly"; has_client_now true | false.
 */
export const ZOHO_INTAKE_FIELDS = {
  /** "Do you book through a host agency?" Note: the profile already fills the yes/no field HOST_AFFILIATED_FIELD; "Not sure" has no value there. */
  booksThroughHost: null as string | null,
  /** "Have you sold Costa Rica before?" Never / A few trips / Regularly. */
  soldCostaRica: null as string | null,
  /** "Do you have a client interested in Costa Rica right now?" Yes / Not yet. */
  hasClientNow: null as string | null,
} as const;

export const INDEPENDENT_COMPANY = "Independent";
/**
 * Written as a Lead's Company when the advisor left the agency blank and did not
 * say they work on their own. Zoho refuses a Lead without a Company; this value
 * marks it as still to be asked, and the real name replaces it later.
 */
export const PLACEHOLDER_COMPANY = "Not provided yet";

/**
 * True when a Zoho Company value is not a real answer: empty, the placeholder,
 * or "Independent" on the record of an advisor who never said they work on
 * their own (the Hub wrote that for every blank agency until December 2026).
 * Pass `hubIndependent` only when the Hub profile is known.
 */
export function companyUnanswered(company: string | null | undefined, hubIndependent?: boolean): boolean {
  const v = (company ?? "").trim().toLowerCase();
  if (!v || v === PLACEHOLDER_COMPANY.toLowerCase()) return true;
  return v === INDEPENDENT_COMPANY.toLowerCase() && hubIndependent === false;
}

export const LEAD_SOURCES = {
  agentsHub: "Agents Hub",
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
};

/** A Zoho Lead from our values. Empty optional values are left out. */
export function buildZohoLead(input: LeadInput): ZohoRecord {
  const f = ZOHO_FIELDS;
  const record: ZohoRecord = {
    [f.email]: input.email.trim().toLowerCase(),
    // Zoho refuses a Lead without a last name.
    [f.lastName]: input.lastName.trim() || input.firstName.trim() || "Advisor",
    [f.company]: input.independent ? INDEPENDENT_COMPANY : input.agency.trim() || PLACEHOLDER_COMPANY,
    [f.leadSource]: input.leadSource,
  };
  if (input.firstName.trim()) record[f.firstName] = input.firstName.trim();
  if (input.phone.trim()) record[f.phone] = input.phone.trim();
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
  /** The request arrived by email and a team member entered it: their name. */
  enteredBy?: string | null;
  /** Answers the Booking has no field of its own for (kind of trip, nights, ages, rooming…): label and value, written into the description. */
  details?: [string, string][];
};

/**
 * A Booking from a quote request. API names read from this CRM on 2026-12-16.
 * The name goes without a number: a rule in Zoho puts "Booking-0000" in front.
 */
export function buildZohoDeal(q: DealInput): ZohoRecord {
  const costaRica = /^costa rica$/i.test(q.destination.trim());
  const description = [
    q.enteredBy ? `Received by email. Entered in the TravelXM Agents Hub by ${q.enteredBy}.` : "Requested in the TravelXM Agents Hub.",
    q.sourceTitle ? `From the page: ${q.sourceTitle}` : null,
    q.flexibleDates ? "Dates are flexible." : null,
    !q.startDate ? "No dates chosen yet." : null,
    q.rooms && q.rooms > 5 ? `Rooms: ${q.rooms}` : null,
    ...(q.details ?? []).map(([label, value]) => `${label}: ${value}`),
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

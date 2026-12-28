/**
 * "Who is this email address?" for a request the team starts for an advisor.
 * The Hub is asked first (main address, then a second address), then Zoho CRM.
 * Pure: the two lookups are passed in, so the rules are tested with stand-ins
 * and never need a database or the real CRM.
 */

export type HubAccount = {
  id: string;
  /** The account's main address. Hub emails always go here. */
  email: string;
  firstName: string;
  lastName: string;
  company: string;
  role: "agent" | "content_manager" | "admin";
  /** Switched off in Supabase Auth (banned). */
  disabled: boolean;
  verified: boolean;
  /** Which of the account's addresses was typed. */
  matched: "primary" | "secondary";
  openRequests: { id: number; title: string; status: string }[];
};

export type ZohoPerson = { module: "Leads" | "Contacts"; id: string; firstName: string; lastName: string; company: string };

export type AdvisorLookup =
  | { kind: "invalid" }
  /** A TravelXM team account: no request is created for it. */
  | { kind: "staff"; email: string }
  | { kind: "disabled"; email: string; account: HubAccount }
  | { kind: "hub"; email: string; account: HubAccount }
  | { kind: "zoho"; email: string; person: ZohoPerson }
  /** `zoho`: whether Zoho could be asked. "off": not connected on this site. "down": it did not answer. */
  | { kind: "none"; email: string; zoho: "checked" | "off" | "down" };

export type LookupDeps = {
  findHubAccount: (email: string) => Promise<HubAccount | null>;
  /** Null when Zoho is not connected. */
  findInZoho: ((email: string) => Promise<{ ok: true; data: ZohoPerson | null } | { ok: false }>) | null;
};

/**
 * The address as the Hub stores it: no spaces, lower case, and without the
 * "Name <address>" wrapping an email program adds when an address is copied.
 */
export function normalizeEmail(raw: string | null | undefined): string | null {
  let v = (raw ?? "").trim();
  const wrapped = /<([^<>]+)>\s*$/.exec(v);
  if (wrapped) v = wrapped[1];
  v = v.replace(/^mailto:/i, "").replace(/\s+/g, "").replace(/[.,;]+$/, "").toLowerCase();
  return /^[^@\s<>()"',;]+@[^@\s<>()"',;]+\.[a-z0-9-]{2,}$/.test(v) && v.length <= 254 ? v : null;
}

export async function lookupAdvisor(raw: string, deps: LookupDeps): Promise<AdvisorLookup> {
  const email = normalizeEmail(raw);
  if (!email) return { kind: "invalid" };
  const account = await deps.findHubAccount(email);
  if (account) {
    if (account.role !== "agent") return { kind: "staff", email };
    if (account.disabled) return { kind: "disabled", email, account };
    return { kind: "hub", email, account };
  }
  if (!deps.findInZoho) return { kind: "none", email, zoho: "off" };
  let found: Awaited<ReturnType<NonNullable<LookupDeps["findInZoho"]>>>;
  try {
    found = await deps.findInZoho(email);
  } catch {
    found = { ok: false };
  }
  if (!found.ok) return { kind: "none", email, zoho: "down" };
  if (found.data) return { kind: "zoho", email, person: found.data };
  return { kind: "none", email, zoho: "checked" };
}

/** What the team reads under the email box, in plain words. */
export function lookupSummary(r: AdvisorLookup): string {
  switch (r.kind) {
    case "invalid":
      return "That does not look like an email address. Check it and try again.";
    case "staff":
      return "This address belongs to someone on the TravelXM team. Requests are created for advisors only.";
    case "disabled":
      return "This person has a Hub account, but it is switched off. Switch it back on before creating a request for them.";
    case "hub":
      return r.account.matched === "secondary"
        ? `This is a second address of ${r.account.firstName || r.account.email}'s Hub account. Emails go to their main address, ${r.account.email}.`
        : "This person already has a Hub account. The request is added to it.";
    case "zoho":
      return `Not in the Hub yet, but Zoho CRM knows this person (${r.person.module === "Contacts" ? "a Contact" : "a Lead"}). The Hub creates their account and links it to that record. No second record is made in Zoho.`;
    case "none":
      return r.zoho === "checked"
        ? "New to TravelXM: not in the Hub and not in Zoho CRM. Add their name below. The Hub creates their account and sends them to Zoho as a Lead."
        : r.zoho === "down"
          ? "Not in the Hub. Zoho CRM did not answer just now, so it could not be checked. Add their name below: the Hub creates the account now and sorts out Zoho by itself later, without making a duplicate."
          : "Not in the Hub. Zoho CRM is not connected on this site, so it could not be checked. Add their name below: the Hub creates the account now and sends it to Zoho when it is connected.";
  }
}

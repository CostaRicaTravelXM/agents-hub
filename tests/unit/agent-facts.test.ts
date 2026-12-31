import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentFacts, cardRows, crmFields, crmText, type AgentInfo } from "@/lib/hub/agent-facts";
import { closeHostMatch, isNewAgency } from "@/lib/hub/host-match";
import { findRecordsByEmails, resetZohoToken } from "@/lib/zoho/client";

const info = (over: Partial<AgentInfo> = {}): AgentInfo => ({
  profile: { company: "Sunlit Travel", country: "United States", phone: "+1 305 555 0100", job_title: null, is_independent: false },
  answers: null,
  intake: null,
  crm: null,
  ...over,
});
const value = (i: AgentInfo, key: string) => agentFacts(i).find((f) => f.key === key)!;

describe("everything we know about an agent", () => {
  it("takes what the agent told the Hub first, fills the gaps from Zoho and shows where they differ", () => {
    const i = info({ crm: { module: "Contacts", id: "1", record: { Phone: "(1) 305-555-0100", Mobile: "+1 786 555 0101", Account_Name: { name: "Sunlit Group", id: "9" }, Mailing_City: "Miami", Owner: { name: "Dana" }, Created_Time: "2026-03-02T10:00:00-06:00" } } });
    // The same number written another way is not a difference.
    expect(value(i, "phone")).toMatchObject({ value: "+1 305 555 0100", inZoho: null });
    expect(value(i, "mobile").value).toBe("+1 786 555 0101");
    expect(value(i, "company")).toMatchObject({ value: "Sunlit Travel", inZoho: "Sunlit Group" });
    expect([value(i, "city").value, value(i, "zoho_owner").value, value(i, "zoho_created").value]).toEqual(["Miami", "Dana", "2026-03-02"]);
  });

  it("puts a number on the card even when only Zoho has it, or only a mobile is known", () => {
    const blank = { company: null, country: null, phone: null, job_title: null, is_independent: false };
    const phoneRow = (over: Partial<AgentInfo>) => cardRows(info({ profile: blank, ...over }))[1];
    const zoho = (record: Record<string, unknown>): Partial<AgentInfo> => ({ crm: { module: "Leads", id: "1", record } });
    expect(phoneRow(zoho({ Mobile: "+1 786 555 0101" }))).toEqual(["Mobile", "+1 786 555 0101"]);
    expect(phoneRow(zoho({ Phone: "+1 305 555 0100", Mobile: "+1 786 555 0101" }))).toEqual(["Phone", "+1 305 555 0100"]);
    expect(phoneRow({ answers: { mobile: "+1 786 555 0101" } })).toEqual(["Mobile", "+1 786 555 0101"]);
    expect(phoneRow({})).toEqual(["Phone", ""]);
    // The number kept in the Hub stays first.
    expect(cardRows(info(zoho({ Phone: "+1 999 555 0199", Company: "Other", Country: "Canada" })))).toEqual([["Agency", "Sunlit Travel"], ["Phone", "+1 305 555 0100"], ["Country", "United States"]]);
    expect(cardRows(info({ profile: { ...blank, is_independent: true }, ...zoho({ Country: "Canada" }) }))).toEqual([["Agency", "Independent agent"], ["Phone", ""], ["Country", "Canada"]]);
  });

  it("reads a Lead's own address fields", () => {
    const i = info({ crm: { module: "Leads", id: "1", record: { City: "Austin", State: "TX", Zip_Code: "78701", Lead_Status: "New" } } });
    expect(["city", "state", "zip", "zoho_kind", "zoho_status"].map((k) => value(i, k).value)).toEqual(["Austin", "TX", "78701", "Lead", "New"]);
  });

  it("says whether they are independent, under a host agency or have an agency of their own", () => {
    const works = (over: Partial<AgentInfo>) => value(info(over), "partner_type").value;
    const host = { host_agency: "Cruise Brothers", sold_costa_rica: null, has_client_now: null, books_through_host: "yes" };
    expect(works({ answers: { partner_type: "Host Agency" } })).toBe("Host Agency");
    expect(works({ profile: { ...info().profile, company: null, is_independent: true } })).toBe("Independent Travel Agent");
    expect(works({ intake: host })).toBe("Travel Agent under host agency");
    expect(works({})).toBe("Has a travel agency");
    expect(value(info({ intake: host }), "host_agency").value).toBe("Cruise Brothers");
    // Said "no" later, in the full form: the name from sign-up no longer counts.
    expect(value(info({ intake: host, answers: { host_affiliated: "no" } }), "host_agency").value).toBe("");
  });

  it("lists every filled Zoho field in plain words, without Zoho's own bookkeeping", () => {
    expect(crmFields({ id: "1", $approved: true, Layout: { name: "x" }, Lead_Source: "Agents Hub", Empty: null, Not_Ticked: false, VIP: true, Trips: 4, Tag: [{ name: "a" }, { name: "b" }] })).toEqual([
      ["Lead Source", "Agents Hub"], ["Tag", "a, b"], ["Trips", "4"], ["VIP", "Yes"],
    ]);
    expect(crmText("-None-")).toBe("");
  });
});

describe("a host agency that is not in Zoho yet", () => {
  const list = ["Cruise Brothers", "Fora Travel"];
  it("is new only when no agency has that name, however it is typed", () => {
    expect(isNewAgency("Palm Tree Travel", list)).toBe(true);
    expect(isNewAgency("cruise bros", list)).toBe(false);
    expect(isNewAgency("Fora Travel", list)).toBe(false);
    // With no list to compare with, nothing is claimed.
    expect(isNewAgency("Palm Tree Travel", [])).toBe(false);
    expect(closeHostMatch("Palm Tree Travel", list)).toBeNull();
  });
});

describe("reading many Zoho records at once", () => {
  beforeEach(() => {
    resetZohoToken();
    for (const [k, v] of Object.entries({ ZOHO_CLIENT_ID: "id", ZOHO_CLIENT_SECRET: "s", ZOHO_REFRESH_TOKEN: "r", ZOHO_API_URL: "https://api.zoho.test", ZOHO_ACCOUNTS_URL: "https://accounts.zoho.test" })) vi.stubEnv(k, v);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("asks for 100 addresses at a time, each one once, and for every field", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/oauth/")) return new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }));
      urls.push(decodeURIComponent(url));
      return urls.length === 1 ? new Response(JSON.stringify({ data: [{ id: "7", Email: "A0@x.test", City: "Miami" }] })) : new Response(null, { status: 204 });
    }));
    const res = await findRecordsByEmails("Contacts", [...Array.from({ length: 150 }, (_, i) => `a${i}@x.test`), "A0@X.test"]);
    expect(res).toEqual({ ok: true, data: [{ email: "a0@x.test", id: "7", record: { id: "7", Email: "A0@x.test", City: "Miami" } }] });
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain("/Contacts/search?criteria=(Email:in:a0@x.test,a1@x.test,");
    expect(urls[0]).not.toContain("fields=");
    expect(urls[1].split(",")).toHaveLength(50);
  });
});

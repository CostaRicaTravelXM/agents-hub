import { describe, expect, it, vi } from "vitest";
import { lookupAdvisor, lookupSummary, normalizeEmail, type HubAccount, type LookupDeps, type ZohoPerson } from "@/lib/hub/advisor-lookup";
import { LINK_DAYS, cleanCode, hashCode, hashToken, linkOutcome, looksLikeToken, maskEmail, newCode, newToken, sameHash } from "@/lib/hub/quote-link-token";
import { proposalSchema, requestSchema } from "@/lib/hub/quote-request";
import { buildZohoDeal, type DealInput } from "@/lib/zoho/fields";

const account = (over: Partial<HubAccount> = {}): HubAccount => ({ id: "u1", email: "kate@sunlit.test", firstName: "Kate", lastName: "Miller", company: "Sunlit Travel", role: "agent", disabled: false, verified: false, matched: "primary", openRequests: [], ...over });
const zohoPerson: ZohoPerson = { module: "Leads", id: "Z9", firstName: "Kate", lastName: "Miller", company: "Sunlit Travel" };
const deps = (hub: HubAccount | null, zoho: LookupDeps["findInZoho"] = null) => {
  const d = { findHubAccount: vi.fn(async () => hub), findInZoho: zoho };
  return d;
};

describe("the address staff type (C1)", () => {
  it("is read the way it was pasted: capitals, spaces, a name around it", () => {
    expect(normalizeEmail("  Kate.Miller@Sunlit.TEST ")).toBe("kate.miller@sunlit.test");
    expect(normalizeEmail("Kate Miller <Kate@Sunlit.test>")).toBe("kate@sunlit.test");
    expect(normalizeEmail("mailto:kate@sunlit.test;")).toBe("kate@sunlit.test");
    expect(normalizeEmail("kate @ sunlit.test")).toBe("kate@sunlit.test");
  });
  it("refuses what is not an address", () => {
    for (const bad of ["", "kate", "kate@", "@sunlit.test", "kate@sunlit", "a@b@c.test", null, undefined]) expect(normalizeEmail(bad)).toBeNull();
  });
});

describe("who is this address? (C1)", () => {
  it("finds the Hub account first and never asks Zoho", async () => {
    const zoho = vi.fn();
    const d = deps(account(), zoho);
    const r = await lookupAdvisor(" KATE@sunlit.test", d);
    expect(r).toMatchObject({ kind: "hub", email: "kate@sunlit.test" });
    expect(d.findHubAccount).toHaveBeenCalledWith("kate@sunlit.test");
    expect(zoho).not.toHaveBeenCalled();
  });
  it("says so when the address is a second address, and where emails go (C7)", async () => {
    const r = await lookupAdvisor("kate.home@mail.test", deps(account({ matched: "secondary" })));
    expect(r.kind).toBe("hub");
    expect(lookupSummary(r)).toMatch(/second address.*main address, kate@sunlit\.test/);
  });
  it("refuses a TravelXM team address and a switched-off account, plainly", async () => {
    const staff = await lookupAdvisor("boss@travelxm.test", deps(account({ role: "admin" })));
    expect(staff.kind).toBe("staff");
    expect(lookupSummary(staff)).toMatch(/TravelXM team/);
    const off = await lookupAdvisor("kate@sunlit.test", deps(account({ disabled: true })));
    expect(off.kind).toBe("disabled");
    expect(lookupSummary(off)).toMatch(/switched off/);
  });
  it("falls back to Zoho, and links to the record it finds", async () => {
    const r = await lookupAdvisor("kate@sunlit.test", deps(null, async () => ({ ok: true, data: zohoPerson })));
    expect(r).toEqual({ kind: "zoho", email: "kate@sunlit.test", person: zohoPerson });
    expect(lookupSummary(r)).toMatch(/No second record is made in Zoho/);
  });
  it("tells apart: not in Zoho, Zoho not connected, Zoho not answering", async () => {
    expect(await lookupAdvisor("new@agency.test", deps(null, async () => ({ ok: true, data: null })))).toMatchObject({ kind: "none", zoho: "checked" });
    expect(await lookupAdvisor("new@agency.test", deps(null, null))).toMatchObject({ kind: "none", zoho: "off" });
    expect(await lookupAdvisor("new@agency.test", deps(null, async () => ({ ok: false })))).toMatchObject({ kind: "none", zoho: "down" });
    const thrown = await lookupAdvisor("new@agency.test", deps(null, async () => { throw new Error("timeout"); }));
    expect(thrown).toMatchObject({ kind: "none", zoho: "down" });
    expect(lookupSummary(thrown)).toMatch(/did not answer/);
  });
  it("does not look anywhere for something that is not an address", async () => {
    const d = deps(account());
    expect(await lookupAdvisor("not an email", d)).toEqual({ kind: "invalid" });
    expect(d.findHubAccount).not.toHaveBeenCalled();
  });
});

describe("the link in the email (C4)", () => {
  it("is long, random, and only its hash is kept", () => {
    const a = newToken();
    const b = newToken();
    expect(a).not.toBe(b);
    expect(looksLikeToken(a)).toBe(true);
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(a)).not.toContain(a);
    expect(LINK_DAYS).toBe(5);
  });
  it("refuses a garbled or cut token before the database is asked", () => {
    for (const bad of ["", "abc", newToken().slice(0, 42), newToken() + "x", "../../etc/passwd".padEnd(43, "a"), 12, null]) expect(looksLikeToken(bad)).toBe(false);
  });
  it("compares hashes in full", () => {
    const h = hashToken(newToken());
    expect(sameHash(h, h)).toBe(true);
    expect(sameHash(h, h.slice(0, -1) + (h.endsWith("0") ? "1" : "0"))).toBe(false);
    expect(sameHash(h, h.slice(0, 10))).toBe(false);
  });
  it("decides what a visitor gets", () => {
    const ok = { state: "ok" as const, userId: "u1" };
    expect(linkOutcome(ok, null)).toBe("view");
    expect(linkOutcome(ok, "u1")).toBe("own");
    expect(linkOutcome(ok, "u2")).toBe("other");
    expect(linkOutcome({ state: "expired", userId: "u1" }, null)).toBe("ask");
    expect(linkOutcome({ state: "revoked", userId: "u1" }, "u2")).toBe("ask");
    expect(linkOutcome(null, "u1")).toBe("ask");
  });
});

describe("the 6-digit code (C4)", () => {
  it("is six digits, also when it starts with zeros", () => {
    for (let i = 0; i < 50; i++) expect(newCode()).toMatch(/^\d{6}$/);
  });
  it("is read the way people type it", () => {
    expect(cleanCode("123 456")).toBe("123456");
    expect(cleanCode("123-456")).toBe("123456");
    expect(cleanCode("12345")).toBeNull();
    expect(cleanCode("1234567")).toBeNull();
    expect(cleanCode(undefined)).toBeNull();
  });
  it("is tied to the link it was asked for", () => {
    expect(hashCode(1, "123456")).not.toBe(hashCode(2, "123456"));
    expect(hashCode(1, "123456")).toBe(hashCode(1, "123456"));
  });
  it("shows the address masked", () => {
    expect(maskEmail("anna@agency.com")).toBe("a•••@agency.com");
    expect(maskEmail("nonsense")).toBe("your email address");
  });
});

describe("the trip and the quote staff enter (C3)", () => {
  it("uses the advisor form's own rules", () => {
    const key = "0a1b2c3d-0000-4000-8000-000000000001";
    expect(requestSchema.safeParse({ client_key: key, adults: "2", notes: "Some time in March" }).success).toBe(true);
    // No dates and no word about when: the same question the advisor's form asks.
    expect(requestSchema.safeParse({ client_key: key, adults: "2" }).success).toBe(false);
    expect(requestSchema.safeParse({ client_key: key, adults: "0" }).success).toBe(false);
    expect(requestSchema.safeParse({ client_key: key, adults: "2", start_date: "2031-05-10", end_date: "2031-05-01" }).success).toBe(false);
  });
  it("takes a quote as a link or a PDF, never neither", () => {
    expect(proposalSchema.safeParse({ url: "https://travefy.test/p/1" }).success).toBe(true);
    expect(proposalSchema.safeParse({ url: "http://travefy.test/p/1" }).success).toBe(false);
    expect(proposalSchema.safeParse({ total_price: "100" }).success).toBe(false);
    expect(proposalSchema.safeParse({ file: { key: "documents/offers/x.pdf", name: "x.pdf" } }).success).toBe(false);
  });
});

describe("the Booking of a request that came by email (Zoho)", () => {
  const base: DealInput = {
    title: "Miller family", stage: "Request", contactId: "C1", accountId: null, destination: "Costa Rica", startDate: null, endDate: null, flexibleDates: true,
    adults: 2, children: 0, budgetPerPerson: null, departureCity: null, purpose: null, rooms: null, interests: null, notes: null, sourceTitle: null, hubUrl: "https://hub.test/admin/quotes/1",
  };
  it("says so in the description, and adds no field Zoho does not have", () => {
    const plain = buildZohoDeal(base);
    const byEmail = buildZohoDeal({ ...base, enteredBy: "Laura Staff" });
    expect(String(byEmail.Description)).toMatch(/^Received by email\. Entered in the TravelXM Agents Hub by Laura Staff\./);
    expect(String(plain.Description)).not.toMatch(/Received by email/);
    expect(Object.keys(byEmail).sort()).toEqual(Object.keys(plain).sort());
  });
});

import { describe, expect, it } from "vitest";
import { QUOTE_STAGES, QUOTE_STATUSES, advisorActions, defaultQuoteTitle, isOpen, statusFromZoho, travelersLabel, tripDates, zohoStage } from "@/lib/hub/quote-stages";
import { buildZohoDeal, type DealInput } from "@/lib/zoho/fields";
import { absoluteLink, readPayload, renderNotificationHtml, renderNotificationText } from "@/lib/hub/email-templates";

describe("quote stages and Zoho", () => {
  it("names every Hub stage as the Bookings module does, and reads each one back", () => {
    expect(QUOTE_STATUSES.map(zohoStage)).toEqual(["Request", "Quoted", "Renegotiating", "Accepted", "Deposit Paid", "Booked", "Completed", "Closed Lost", "Cancelled"]);
    for (const s of QUOTE_STATUSES) expect(statusFromZoho(QUOTE_STAGES[s].zoho)).toBe(s);
  });

  it("understands the older stage names that only exist in Zoho", () => {
    expect(statusFromZoho("Closed Won")).toBe("booked");
    expect(statusFromZoho("Booked.")).toBe("booked");
    expect(statusFromZoho("Negotiation/Review")).toBe("renegotiating");
    expect(statusFromZoho("Closed-Lost to Competition")).toBe("lost");
    expect(statusFromZoho(" deposit paid ")).toBe("deposit_paid");
  });

  it("ignores a stage it does not know instead of guessing", () => {
    for (const v of ["Some New Stage", "", null, undefined, 7]) expect(statusFromZoho(v)).toBeNull();
  });

  it("offers the advisor only what the stage allows", () => {
    expect(advisorActions("request")).toEqual({ accept: false, requestChanges: false, cancel: true });
    expect(advisorActions("quoted")).toEqual({ accept: true, requestChanges: true, cancel: true });
    expect(advisorActions("renegotiating")).toEqual({ accept: false, requestChanges: false, cancel: true });
    for (const s of ["accepted", "deposit_paid", "booked", "completed", "lost", "cancelled"] as const) expect(advisorActions(s)).toEqual({ accept: false, requestChanges: false, cancel: false });
    expect(QUOTE_STATUSES.filter((s) => !isOpen(s))).toEqual(["completed", "lost", "cancelled"]);
  });

  it("writes dates and travelers the way people read them", () => {
    expect(tripDates("2027-03-12", "2027-03-19")).toBe("12–19 Mar 2027");
    expect(tripDates("2027-03-28", "2027-04-04")).toBe("28 Mar – 4 Apr 2027");
    expect(tripDates("2026-12-28", "2027-01-04")).toBe("28 Dec 2026 – 4 Jan 2027");
    expect(tripDates("2027-03-12", null, true)).toBe("from 12 Mar 2027 (flexible)");
    expect(tripDates(null, null)).toBe("dates open");
    expect(travelersLabel(1, 0)).toBe("1 adult");
    expect(travelersLabel(2, 2)).toBe("2 adults, 2 under 14");
    expect(defaultQuoteTitle({ destination: "Costa Rica", start_date: "2027-03-12", end_date: "2027-03-19", adults: 2, children: 2 })).toBe("Costa Rica, 12–19 Mar 2027, 4 travelers");
    expect(defaultQuoteTitle({ destination: "Costa Rica", start_date: null, end_date: null, adults: 1, children: 0 })).toBe("Costa Rica, 1 traveler");
  });
});

describe("a Booking from a quote request", () => {
  const base: DealInput = {
    title: "Group trip", stage: "Request", contactId: "C1", accountId: null, destination: "Costa Rica", startDate: null, endDate: null, flexibleDates: true,
    adults: 9, children: 3, budgetPerPerson: null, departureCity: null, purpose: null, rooms: null, interests: null, notes: null, sourceTitle: null, hubUrl: "https://hub.test/admin/quotes/1",
  };

  it("leaves out what the advisor did not say and keeps to the CRM's picklists", () => {
    const deal = buildZohoDeal(base);
    expect(deal).toMatchObject({ Deal_Name: "Group trip", Number_of_Travelers: "10+", Number_of_Travelers_under_14: "3", Destination_Country: "Costa Rica" });
    for (const key of ["Account_Name", "Owner", "Check_in", "Check_out", "Budget_per_person", "Purpose", "Number_of_rooms_h", "Other_excursions", "Other_Destination_Country", "Amount"]) expect(deal).not.toHaveProperty(key);
    expect(String(deal.Description)).toMatch(/Dates are flexible\.[\s\S]*No dates chosen yet\./);
  });

  it("files a purpose, a destination or a room count the picklists do not have under Other", () => {
    const deal = buildZohoDeal({ ...base, purpose: "Company retreat", destination: "Panama", rooms: 12 });
    expect(deal).toMatchObject({ Purpose: "Other", Other_Trip_Purpose: "Company retreat", Destination_Country: "Other", Other_Destination_Country: "Panama" });
    expect(deal).not.toHaveProperty("Number_of_rooms_h");
    expect(String(deal.Description)).toContain("Rooms: 12");
    expect(buildZohoDeal({ ...base, purpose: "Girls' Getaway" }).Purpose).toBe("Girls' Getaway");
  });
});

describe("a notification as an email", () => {
  const o = { appUrl: "https://hub.test/", kind: "quote" as const };

  it("carries the message itself and a button straight to the place", () => {
    const n = readPayload({ heading: "TravelXM replied to your quote request", body: "Yes, Arenal has a great one.\nSee you soon.", href: "/quotes/1001", cta: "Open your quote", quote: "Family trip", ref: "Booking-0964" });
    const html = renderNotificationHtml(n, o);
    expect(html).toContain("Yes, Arenal has a great one.<br />See you soon.");
    expect(html).toContain('href="https://hub.test/quotes/1001"');
    expect(html).toContain("Booking-0964 · Family trip");
    expect(html).not.toContain("Stop these announcement emails");
    const text = renderNotificationText(n, o);
    expect(text).toContain("Open your quote: https://hub.test/quotes/1001");
  });

  it("escapes what people typed", () => {
    const html = renderNotificationHtml(readPayload({ heading: "<b>Hi</b>", body: '<img src=x onerror="alert(1)">' }), o);
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;b&gt;Hi&lt;/b&gt;");
  });

  it("links only to Hub pages or https addresses", () => {
    expect(absoluteLink("/offers", "https://hub.test")).toBe("https://hub.test/offers");
    expect(absoluteLink("https://travelxm.com/x", "https://hub.test")).toBe("https://travelxm.com/x");
    for (const bad of ["javascript:alert(1)", "//evil.test", "http://plain.test", "", null]) expect(absoluteLink(bad, "https://hub.test")).toBeNull();
  });

  it("gives an announcement its unsubscribe link, and a broken payload a safe default", () => {
    const html = renderNotificationHtml(readPayload(null), { appUrl: "https://hub.test", kind: "announcement", unsubscribeUrl: "https://hub.test/unsubscribe?t=abc" });
    expect(html).toContain("A message from TravelXM");
    expect(html).toContain('href="https://hub.test/unsubscribe?t=abc"');
  });
});

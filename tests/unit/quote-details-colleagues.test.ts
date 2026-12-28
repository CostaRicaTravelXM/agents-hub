import { describe, expect, it } from "vitest";
import { requestSchema } from "@/lib/hub/quote-request";
import { quoteRequestDetails } from "@/lib/hub/quote-stages";
import { agesLabel, nightsBetween, nightsNote, parseAges, quoteExtraDetails } from "@/lib/hub/quote-details";
import { MAX_COLLEAGUES, checkColleague, checkColleagueList, colleagueEmail, colleagueEmailLeaves, colleagueOf, inCopyHeading } from "@/lib/hub/quote-colleagues";
import { linkOutcome } from "@/lib/hub/quote-link-token";
import { emailsInBatches, readPayload, renderNotificationHtml, renderNotificationText } from "@/lib/hub/email-templates";
import { buildZohoDeal } from "@/lib/zoho/fields";

const form = (over: Record<string, unknown> = {}) => ({ client_key: "0b0e7a2e-6d2c-4d0e-9a51-0a7d0d1d4c11", adults: "2", notes: "A week in March.", ...over });
const parse = (over: Record<string, unknown> = {}) => requestSchema.safeParse(form(over));
const errorAt = (over: Record<string, unknown>, field: string) => {
  const r = parse(over);
  return r.success ? null : (r.error.issues.find((i) => i.path[0] === field)?.message ?? null);
};

describe("the optional details of a request (C9): what the form may send", () => {
  it("needs none of them: a request with only travelers and a note still passes, with every new answer empty", () => {
    const r = parse();
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({ trip_kind: null, nights: null, arrival_airport: null, arrival_airport_other: null, children_ages: [], rooming: null, activity_level: null, budget_includes_flights: null });
    // Empty boxes, as a browser sends them.
    expect(parse({ trip_kind: "", nights: "", arrival_airport: "", arrival_airport_other: "", children_ages: "", rooming: "", activity_level: "", budget_includes_flights: "" }).success).toBe(true);
  });

  it("keeps every answer that was given", () => {
    const r = parse({ children: "2", trip_kind: "villa", nights: "7", arrival_airport: "other", arrival_airport_other: " Tamarindo ", children_ages: "6, 15", rooming: " 2 adults in one room ", activity_level: "active", budget_includes_flights: "unsure" });
    expect(r.data).toMatchObject({ trip_kind: "villa", nights: 7, arrival_airport: "other", arrival_airport_other: "Tamarindo", children_ages: [6, 15], rooming: "2 adults in one room", activity_level: "active", budget_includes_flights: "unsure" });
  });

  it("accepts each choice on the lists and refuses anything else in plain words", () => {
    for (const k of ["package", "tours_transfers", "villa", "group", "unsure"]) expect(errorAt({ trip_kind: k }, "trip_kind")).toBeNull();
    for (const k of ["SJO", "LIR", "not_booked", "other"]) expect(errorAt({ arrival_airport: k }, "arrival_airport")).toBeNull();
    for (const k of ["easy", "moderate", "active"]) expect(errorAt({ activity_level: k }, "activity_level")).toBeNull();
    for (const k of ["yes", "no", "unsure"]) expect(errorAt({ budget_includes_flights: k }, "budget_includes_flights")).toBeNull();
    for (const field of ["trip_kind", "arrival_airport", "activity_level", "budget_includes_flights"]) expect(errorAt({ [field]: "something else" }, field)).toBe("Choose one of the answers, or leave it open");
  });

  it("nights: 1 to 365, whole numbers", () => {
    expect(errorAt({ nights: "1" }, "nights")).toBeNull();
    expect(errorAt({ nights: "365" }, "nights")).toBeNull();
    for (const bad of ["0", "366", "2.5", "a week", "-3"]) expect(errorAt({ nights: bad }, "nights")).toBe("Enter the number of nights, from 1 to 365");
  });

  it("nights that disagree with the dates are never an error", () => {
    const start = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
    const end = new Date(Date.now() + 67 * 86_400_000).toISOString().slice(0, 10);
    expect(parse({ start_date: start, end_date: end, nights: "5" }).success).toBe(true);
    expect(parse({ start_date: start, end_date: end, nights: "20" }).success).toBe(true);
  });

  it("children's ages: 0 to 17, empty boxes left out, never more ages than children", () => {
    expect(parse({ children: "3", children_ages: "0,17" }).data?.children_ages).toEqual([0, 17]);
    expect(parse({ children: "3", children_ages: "5,,9," }).data?.children_ages).toEqual([5, 9]);
    expect(parse({ children: "2", children_ages: [4, "11"] }).data?.children_ages).toEqual([4, 11]);
    // Fewer ages than children is fine: the advisor may not know them all.
    expect(parse({ children: "4", children_ages: "7" }).success).toBe(true);
    expect(errorAt({ children: "2", children_ages: "5,18" }, "children_ages")).toBe("Enter each age as a number from 0 to 17. Travelers of 18 and over are adults.");
    expect(errorAt({ children: "2", children_ages: "5,-1" }, "children_ages")).toBe("Enter each age as a number from 0 to 17");
    expect(errorAt({ children: "2", children_ages: "five,6" }, "children_ages")).toBe("Enter each age as a number from 0 to 17");
    expect(errorAt({ children: "2", children_ages: "5,6,7" }, "children_ages")).toBe("You gave more ages than children. Check the number of children.");
    expect(errorAt({ children_ages: "5" }, "children_ages")).toBe("You gave ages but no children. Enter how many children travel.");
    expect(errorAt({ children: "30", children_ages: Array.from({ length: 21 }, () => 5).join(",") }, "children_ages")).toMatch(/^Enter up to 20 ages/);
  });

  it("text answers have a length limit", () => {
    expect(errorAt({ rooming: "x".repeat(500) }, "rooming")).toBeNull();
    expect(errorAt({ rooming: "x".repeat(501) }, "rooming")).toBe("Keep this under 500 characters");
    expect(errorAt({ arrival_airport: "other", arrival_airport_other: "x".repeat(121) }, "arrival_airport_other")).toBe("Keep this under 120 characters");
  });
});

describe("nights and dates", () => {
  it("counts the nights between two dates", () => {
    expect(nightsBetween("2027-03-12", "2027-03-19")).toBe(7);
    expect(nightsBetween("2027-12-30", "2028-01-02")).toBe(3);
    expect(nightsBetween("2027-03-12", "2027-03-12")).toBe(0);
    expect(nightsBetween("2027-03-12", null)).toBeNull();
    expect(nightsBetween("2027-03-19", "2027-03-12")).toBeNull();
    expect(nightsBetween("not a date", "2027-03-12")).toBeNull();
  });

  it("says when the number was filled in from the dates, and notes a difference without blocking", () => {
    expect(nightsNote(7, "2027-03-12", "2027-03-19", true)).toBe("Filled in from your dates: 7 nights. Change it if the trip is shorter.");
    expect(nightsNote(7, "2027-03-12", "2027-03-19", false)).toBeNull();
    expect(nightsNote(5, "2027-03-12", "2027-03-19")).toBe("Your dates make 7 nights. That is fine if the dates are a window: we will plan 5 nights inside it.");
    expect(nightsNote(1, "2027-03-12", "2027-03-14")).toContain("we will plan 1 night inside it");
    // Nothing to compare with.
    expect(nightsNote(5, "2027-03-12", null)).toBeNull();
    expect(nightsNote(null, "2027-03-12", "2027-03-19")).toBeNull();
  });

  it("reads typed ages", () => {
    expect(parseAges(" 5, 9 ,12")).toEqual([5, 9, 12]);
    expect(parseAges("")).toEqual([]);
    expect(parseAges(undefined)).toEqual([]);
    expect(parseAges("x")).toEqual([NaN]);
    expect(agesLabel([0, 4, 15])).toBe("under 1, 4, 15");
  });
});

describe("the details as they are shown everywhere (one formatter)", () => {
  const base = { destination: "Costa Rica", start_date: "2027-03-12", end_date: "2027-03-19", flexible_dates: false, adults: 2, children: 2, rooms: 2, budget_per_person: 2500, departure_city: "Miami", purpose: null, interests: null, notes: "Two kids.", source_title: null };

  it("an old request, with none of the new answers, lists exactly what it did before", () => {
    expect(quoteRequestDetails(base).map(([label]) => label)).toEqual(["Destination", "Dates", "Travelers", "Rooms", "Budget per person", "Leaving from", "Notes"]);
    expect(quoteExtraDetails(base)).toEqual([]);
    expect(quoteExtraDetails({ trip_kind: null, nights: null, arrival_airport: null, arrival_airport_other: null, children_ages: null, rooming: null, activity_level: null, budget_includes_flights: null })).toEqual([]);
  });

  it("lists every new answer in plain words, next to the question it belongs to", () => {
    const full = { ...base, trip_kind: "tours_transfers", nights: 7, arrival_airport: "LIR", children_ages: [0, 9], rooming: "2 adults in one room, 2 kids in another", activity_level: "easy", budget_includes_flights: "yes" };
    const details = Object.fromEntries(quoteRequestDetails(full));
    expect(details).toMatchObject({
      "Kind of trip": "Tours and transfers only", Nights: "7", "Children's ages": "under 1, 9", Rooming: "2 adults in one room, 2 kids in another",
      Flights: "Included in the budget", "Arrival airport": "Liberia (LIR)", "Activity level": "Easy: short walks, scenic drives, time to rest",
    });
    expect(quoteRequestDetails(full).map(([label]) => label)).toEqual(["Destination", "Kind of trip", "Dates", "Nights", "Travelers", "Children's ages", "Rooms", "Rooming", "Budget per person", "Flights", "Leaving from", "Arrival airport", "Activity level", "Notes"]);
    // The count of children keeps its meaning: travelers under 14, as the Booking in Zoho has it.
    expect(details.Travelers).toBe("2 adults, 2 under 14");
  });

  it("says when the nights and the dates differ, names another airport, and ignores a value it does not know", () => {
    expect(Object.fromEntries(quoteExtraDetails({ start_date: "2027-03-12", end_date: "2027-03-19", nights: 5 })).Nights).toBe("5 (the dates make 7)");
    expect(Object.fromEntries(quoteExtraDetails({ arrival_airport: "other", arrival_airport_other: "Tamarindo" }))["Arrival airport"]).toBe("Tamarindo");
    expect(Object.fromEntries(quoteExtraDetails({ arrival_airport: "other" }))["Arrival airport"]).toBe("Another airport");
    expect(Object.fromEntries(quoteExtraDetails({ arrival_airport: "not_booked" }))["Arrival airport"]).toBe("Flights not booked yet");
    expect(Object.fromEntries(quoteExtraDetails({ budget_includes_flights: "no" })).Flights).toBe("Not included in the budget");
    expect(Object.fromEntries(quoteExtraDetails({ budget_includes_flights: "unsure" })).Flights).toBe("Not sure if the budget includes them");
    expect(quoteExtraDetails({ trip_kind: "constructor", activity_level: "extreme", budget_includes_flights: "maybe", arrival_airport: "XXX" })).toEqual([]);
  });

  it("the email to the team lists them", () => {
    const details = quoteRequestDetails({ ...base, trip_kind: "group", nights: 7, children_ages: [6, 9], activity_level: "active" });
    const mail = readPayload({ heading: "New quote request", body: "x", details });
    const html = renderNotificationHtml(mail, { appUrl: "https://hub.test", kind: "quote" });
    for (const piece of ["Kind of trip", "A group", "Nights", "Children&#39;s ages", "6, 9", "Active: hikes, rafting, early starts"]) expect(html).toContain(piece);
    expect(renderNotificationText(mail, { appUrl: "https://hub.test", kind: "quote" })).toContain("Children's ages: 6, 9");
  });

  it("the mobile on trip is a phone number with its country code, or left open", () => {
    const read = (trip_mobile?: string) => requestSchema.safeParse({ client_key: "00000000-0000-4000-8000-000000000001", adults: "2", notes: "Spring.", trip_mobile });
    for (const [typed, kept] of [["  +1 (305) 555-0123 ", "+1 (305) 555-0123"], ["+506 8888 1234", "+506 8888 1234"], ["", null], [undefined, null]] as const) expect(read(typed)).toMatchObject({ success: true, data: { trip_mobile: kept } });
    for (const wrong of ["call them", "12345", "+1 305 555 0123 ext 4", "1234567890123456"]) expect(read(wrong).success).toBe(false);
  });

  it("the Booking's description in Zoho carries them as text, and no new Zoho field is sent", () => {
    const input = { title: "Family", stage: "Request", contactId: "1", accountId: null, destination: "Costa Rica", startDate: null, endDate: null, flexibleDates: false, adults: 2, children: 1, budgetPerPerson: null, departureCity: null, purpose: null, rooms: null, interests: null, notes: null, sourceTitle: null, hubUrl: "https://hub.test/admin/quotes/1" };
    const plain = buildZohoDeal(input);
    const deal = buildZohoDeal({ ...input, details: quoteExtraDetails({ trip_kind: "villa", nights: 6, children_ages: [8], rooming: "One house", arrival_airport: "SJO", activity_level: "moderate", budget_includes_flights: "no" }) });
    expect(Object.keys(deal).sort()).toEqual(Object.keys(plain).sort());
    for (const line of ["Kind of trip: A house or villa", "Nights: 6", "Children's ages: 8", "Rooming: One house", "Flights: Not included in the budget", "Arrival airport: San José (SJO)", "Activity level: Moderate: a few hours on their feet most days"]) expect(String(deal.Description)).toContain(line);
    expect(String(plain.Description)).not.toContain("Kind of trip");
  });
});

describe("people in copy (C6): who can be added", () => {
  const ctx = { advisorEmails: ["dana@agency.test", "dana.home@mail.test"], inCopy: ["owner@agency.test"] };

  it("accepts an address typed the way it is pasted, with an optional name", () => {
    expect(checkColleague({ email: "  Olive Owner <Olive@Agency.test> ", name: " Olive " }, ctx)).toEqual({ ok: true, email: "olive@agency.test", name: "Olive" });
    expect(checkColleague({ email: "rep@travelxm.test" }, ctx)).toEqual({ ok: true, email: "rep@travelxm.test", name: null });
  });

  it("refuses, in plain words: not an address, the advisor's own or second address, a repeat, someone who opted out, a sixth", () => {
    expect(checkColleague({ email: "olive at agency" }, ctx)).toEqual({ ok: false, error: "That does not look like an email address. Check it and try again." });
    expect(checkColleague({ email: "DANA@agency.test" }, ctx)).toMatchObject({ ok: false, error: "That is your own address. You already get every email about this quote." });
    expect(checkColleague({ email: "dana.home@mail.test" }, { ...ctx, voice: "staff" })).toMatchObject({ ok: false, error: "That is the advisor's own address. They already get every email about this quote." });
    expect(checkColleague({ email: "Owner@agency.test" }, ctx)).toMatchObject({ ok: false, error: "That address is already in copy on this quote." });
    expect(checkColleague({ email: "gone@agency.test" }, { ...ctx, stopped: ["gone@agency.test"] })).toMatchObject({ ok: false, error: "This person asked us to stop emails about this quote, so they cannot be added again." });
    const five = Array.from({ length: MAX_COLLEAGUES }, (_, i) => `p${i}@agency.test`);
    expect(checkColleague({ email: "sixth@agency.test" }, { ...ctx, inCopy: five })).toMatchObject({ ok: false, error: "Up to 5 people can be in copy on a quote. Remove one first." });
    expect(checkColleague({ email: "fifth@agency.test" }, { ...ctx, inCopy: five.slice(1) }).ok).toBe(true);
    expect(checkColleague({ email: "a@b.test", name: "x".repeat(81) }, ctx)).toMatchObject({ ok: false, error: "Keep the name under 80 characters." });
  });

  it("checks a whole list (the team's new-request screen), ignoring empty lines and naming the line with the problem", () => {
    expect(checkColleagueList([{ email: "", name: "" }, { email: "a@agency.test", name: "Ann" }, { email: "B@agency.test" }], ["dana@agency.test"])).toEqual({ ok: true, people: [{ email: "a@agency.test", name: "Ann" }, { email: "b@agency.test", name: null }] });
    expect(checkColleagueList([{ email: "a@agency.test" }, { email: "A@agency.test" }], [])).toMatchObject({ ok: false, index: 1, error: "That address is already in copy on this quote." });
    expect(checkColleagueList([{ email: "dana@agency.test" }], ["dana@agency.test"])).toMatchObject({ ok: false, index: 0, error: "That is the advisor's own address. They already get every email about this quote." });
    expect(checkColleagueList([{ email: "", name: "Only a name" }], [])).toMatchObject({ ok: false, index: 0 });
    expect(checkColleagueList(Array.from({ length: 6 }, (_, i) => ({ email: `p${i}@agency.test` })), [])).toMatchObject({ ok: false, index: 5, error: "Up to 5 people can be in copy on a quote. Remove one first." });
  });
});

describe("people in copy: their emails", () => {
  const who = { name: "Olive Owner", advisorName: "Dana Details", addedByStaff: false, quoteReady: true, days: 5 };

  it("knows which queued email is a copy", () => {
    expect(colleagueOf({ colleague: 12 })).toBe(12);
    expect(colleagueOf({ colleague: "12" })).toBe(12);
    for (const v of [{}, null, { colleague: 0 }, { colleague: "x" }, [1]]) expect(colleagueOf(v)).toBeNull();
  });

  it("is not sent to someone taken out of copy, nor once the request is cancelled or deleted", () => {
    expect(colleagueEmailLeaves({ removedAt: null }, { status: "quoted" })).toBe(true);
    expect(colleagueEmailLeaves({ removedAt: null }, { status: "lost" })).toBe(true);
    expect(colleagueEmailLeaves({ removedAt: "2026-12-22T10:00:00Z" }, { status: "quoted" })).toBe(false);
    expect(colleagueEmailLeaves({ removedAt: null }, { status: "cancelled" })).toBe(false);
    expect(colleagueEmailLeaves({ removedAt: null }, null)).toBe(false);
    expect(colleagueEmailLeaves(null, { status: "quoted" })).toBe(false);
  });

  it("the first email says who added them and that the page only reads", () => {
    const byAdvisor = colleagueEmail({ heading: "You are in copy on a TravelXM quote", href: "/q/abc", intro: true, quote: "Family trip", ref: "Request #7" }, who);
    expect(byAdvisor.payload.body).toContain("Hello Olive,");
    expect(byAdvisor.payload.body).toContain("Dana Details added you to their quote request with TravelXM");
    expect(byAdvisor.payload.body).toContain("The quote is ready to see.");
    expect(byAdvisor.payload.body).toContain("Only Dana can answer the quote.");
    expect(byAdvisor.payload).toMatchObject({ href: "/q/abc", cta: "See the quote", quote: "Family trip", ref: "Request #7" });
    expect(byAdvisor.footer).toBe("You receive this email because Dana Details put you in copy on their quote request in the TravelXM Agents Hub. Replies to this email are not read.");

    const byTeam = colleagueEmail({ heading: "x", intro: true }, { ...who, name: null, addedByStaff: true, quoteReady: false });
    expect(byTeam.payload.body).toMatch(/^The TravelXM team added you to Dana Details's quote request with TravelXM/);
    expect(byTeam.payload.body).toContain("Our team is preparing the quote.");
    expect(byTeam.footer).toContain("because The TravelXM team put you in copy on Dana Details's quote request");
  });

  it("each later email is the advisor's news, without what only the advisor can do", () => {
    const ready = colleagueEmail({ heading: "Your quote is ready", body: "Open it to see the details, accept it or ask for changes.", href: "/q/abc" }, who);
    expect(ready.payload.heading).toBe("The quote is ready");
    expect(ready.payload.body).toContain("News on Dana Details's quote request with TravelXM:");
    expect(ready.payload.body).toContain("Open it to see the details.");
    expect(ready.payload.body).not.toMatch(/accept it|ask for changes/);
    expect(ready.payload.cta).toBe("See the quote");

    // What the team wrote is passed on word for word.
    const reply = colleagueEmail({ heading: "TravelXM replied to your quote request", body: "Yes, your clients can accept it or ask for changes until Friday." }, who);
    expect(reply.payload.heading).toBe("TravelXM replied to the quote request");
    expect(reply.payload.body).toContain("Yes, your clients can accept it or ask for changes until Friday.");
    expect(inCopyHeading("Your quote request is now: Booked")).toBe("The quote request is now: Booked");
    const receipt = colleagueEmail({ heading: "We received your acceptance", body: "You accepted: Option B. Our team will email you the payment details." }, who);
    expect(receipt.payload.heading).toBe("We received the acceptance");
    expect(receipt.payload.body).toContain("Dana accepted: Option B. Our team will email Dana the payment details.");
  });

  it("is rendered with its own way out and its own reason, never the advisor's footer", () => {
    const made = colleagueEmail({ heading: "Your quote is ready", body: "A note.", href: "/q/abc" }, who);
    const options = { appUrl: "https://hub.test", kind: "quote" as const, unsubscribeUrl: "https://hub.test/stop-quote-emails?t=1", unsubscribeLabel: "Stop sending me emails about this quote", footer: made.footer };
    const html = renderNotificationHtml(made.payload, options);
    expect(html).toContain('<a href="https://hub.test/stop-quote-emails?t=1"');
    expect(html).toContain("Stop sending me emails about this quote</a>");
    expect(html).not.toContain("Stop these announcement emails");
    expect(html).not.toContain("because of your quote request");
    expect(html).toContain('href="https://hub.test/q/abc"');
    const text = renderNotificationText(made.payload, options);
    expect(text).toContain("Stop sending me emails about this quote: https://hub.test/stop-quote-emails?t=1");
    expect(text).toContain("put you in copy on their quote request");
  });
});

describe("what a link opens, for the advisor and for a person in copy", () => {
  const advisor = "00000000-0000-0000-0000-00000000000a";
  it("a person in copy reads whoever they are signed in as; the advisor's own link is still kept apart from other accounts", () => {
    expect(linkOutcome({ state: "ok", userId: advisor, colleagueId: 4 }, null)).toBe("view");
    expect(linkOutcome({ state: "ok", userId: advisor, colleagueId: 4 }, "someone-else")).toBe("view");
    expect(linkOutcome({ state: "ok", userId: advisor, colleagueId: 4 }, advisor)).toBe("own");
    expect(linkOutcome({ state: "revoked", userId: advisor, colleagueId: 4 }, null)).toBe("ask");
    expect(linkOutcome({ state: "expired", userId: advisor, colleagueId: 4 }, "someone-else")).toBe("ask");
    expect(linkOutcome({ state: "ok", userId: advisor, colleagueId: null }, "someone-else")).toBe("other");
    expect(linkOutcome({ state: "ok", userId: advisor }, "someone-else")).toBe("other");
  });
});

describe("what Admin says about an announcement by email", () => {
  it("says how many go by email and that they leave in batches, never that all were sent", () => {
    expect(emailsInBatches(2000, 300)).toBe("2,000 by email, in batches of up to 300 a day");
    expect(emailsInBatches(1, 300)).toBe("1 by email");
    expect(emailsInBatches(0, 300)).toBe("nobody by email");
  });
});

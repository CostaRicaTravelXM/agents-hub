import { describe, expect, it } from "vitest";
import { HOME_SECTIONS, defaultSections, isDefaultSections, normalizeHomeSettings, normalizeSections, parseSections } from "@/lib/hub/home";
import { COMMISSION_LINK_LABEL, commissionLine, commissionPercent, pickCommissionFaq, standardCommissionSentence } from "@/lib/hub/commission";
import { famApplicationsOpen, famApplyFacts, famApplySchema, famSpotsLabel, offerHasPitch, offerPitchSchema, offerPrefill, parseList } from "@/lib/hub/selling";
import { hubToday } from "@/lib/hub/today";
import { requestSchema } from "@/lib/hub/quote-request";
import { quoteRequestDetails } from "@/lib/hub/quote-stages";

const ids = (list: { id: string }[]) => list.map((s) => s.id);

describe("Home leads with selling", () => {
  it("the standard order is the quote card, the advisor's quotes, learning, tiles, FAM trips, offers", () => {
    expect(ids(defaultSections())).toEqual(["quote_cta", "quotes", "lead", "modules", "fam_trips", "offers"]);
    expect(HOME_SECTIONS.map((s) => s.id)).toEqual(ids(defaultSections()));
    expect(isDefaultSections(defaultSections())).toBe(true);
  });

  it("an order staff stored still wins, even the old standard one", () => {
    const old = ["lead", "quote_cta", "modules", "quotes", "fam_trips", "offers"].map((id) => ({ id, visible: true }));
    expect(ids(normalizeSections({ sections: old }))).toEqual(ids(old));
    expect(isDefaultSections(normalizeSections({ sections: old }))).toBe(false);
  });

  it("merging with a stored order: sections it does not name are appended in the standard order, unknown ids are ignored", () => {
    const got = normalizeSections({ sections: [{ id: "offers", visible: false }, { id: "weather", visible: true }, { id: "lead", visible: true }] });
    expect(ids(got)).toEqual(["offers", "lead", "quote_cta", "quotes", "modules", "fam_trips"]);
    expect(got[0].visible).toBe(false);
    expect(got.slice(1).every((s) => s.visible)).toBe(true);
    expect(() => parseSections([{ id: "weather", visible: true }])).toThrow();
  });

  it("a commission wording stored by an older version is not read any more", () => {
    expect(normalizeHomeSettings({ commission_note: "Our words." })).not.toHaveProperty("commissionNote");
  });
});

describe("the commission sentence", () => {
  const pays = { id: "a", question: "What commission does TravelXM pay?", answer: "TravelXM pays a 15% commission on the total sale amount." };
  const how = { id: "b", question: "How is commission paid?", answer: "The commission is paid by check." };
  const other = { id: "c", question: "Do clients need rain gear?", answer: "Yes, 100% of the time." };

  it("no published commission FAQ, no sentence", () => {
    expect(pickCommissionFaq([])).toBeNull();
    expect(pickCommissionFaq([other])).toBeNull();
    expect(commissionLine(null)).toBeNull();
  });

  it("picks the commission FAQ that states a percentage, wherever it sits", () => {
    expect(pickCommissionFaq([other, how, pays])?.id).toBe("a");
    expect(pickCommissionFaq([how])?.id).toBe("b");
  });

  it("quotes the percentage if and only if the FAQ states one", () => {
    expect(commissionPercent(pays.answer)).toBe("15%");
    expect(commissionPercent("TravelXM pays 12.5 % on the sale.")).toBe("12.5%");
    expect(commissionPercent(how.answer)).toBeNull();
    // Two different figures: the Hub does not choose between them.
    expect(commissionPercent("10% on tours and 15% on packages.")).toBeNull();
    expect(standardCommissionSentence(pays)).toBe("You earn a 15% commission on the trips you sell with TravelXM.");
    expect(standardCommissionSentence(how)).toBe("You earn commission on the trips you sell with TravelXM.");
    expect(standardCommissionSentence(how)).not.toMatch(/\d/);
  });

  it("the line links to that FAQ, open", () => {
    expect(commissionLine(pays)).toEqual({ text: "You earn a 15% commission on the trips you sell with TravelXM.", href: "/faqs?open=a#faq-a", linkLabel: COMMISSION_LINK_LABEL });
  });

  it("the sentence only ever comes from the FAQ", () => {
    expect(commissionLine(pays)?.text).toBe(standardCommissionSentence(pays));
    expect(commissionLine(how)?.text).toBe("You earn commission on the trips you sell with TravelXM.");
  });
});

describe("what an offer may carry", () => {
  it("lists typed by staff become clean lists", () => {
    expect(parseList("Arenal,  Manuel Antonio ,, arenal", "comma")).toEqual(["Arenal", "Manuel Antonio"]);
    expect(parseList("- Hotels\r\n\n• Transfers\n  Breakfast  ")).toEqual(["Hotels", "Transfers", "Breakfast"]);
    expect(parseList(null)).toEqual([]);
  });

  it("everything is optional, and empty stays empty", () => {
    const v = offerPitchSchema.parse({ nights: "", ideal_client: "  ", course_id: "" });
    expect(v).toEqual({ nights: null, places: [], ideal_client: null, included: [], not_included: [], course_id: null });
    expect(offerHasPitch(v)).toBe(false);
  });

  it("accepts a full set and refuses what is out of range", () => {
    const v = offerPitchSchema.parse({ nights: "4", places: ["Arenal", "Manuel Antonio"], ideal_client: " Couples. ", included: ["Hotels"], not_included: ["Flights"], course_id: "00000000-0000-4000-8000-000000000001" });
    expect(v.nights).toBe(4);
    expect(v.ideal_client).toBe("Couples.");
    expect(offerHasPitch(v)).toBe(true);
    expect(offerPitchSchema.safeParse({ nights: "0" }).success).toBe(false);
    expect(offerPitchSchema.safeParse({ nights: "61" }).success).toBe(false);
    expect(offerPitchSchema.safeParse({ nights: "2.5" }).success).toBe(false);
    expect(offerPitchSchema.safeParse({ nights: "", places: Array(13).fill("x") }).success).toBe(false);
    expect(offerPitchSchema.safeParse({ nights: "", included: ["x".repeat(121)] }).success).toBe(false);
    expect(offerPitchSchema.safeParse({ nights: "", ideal_client: "x".repeat(401) }).success).toBe(false);
    expect(offerPitchSchema.safeParse({ nights: "", course_id: "not-an-id" }).success).toBe(false);
  });

  it("“Request a quote for this” starts the request with the offer's nights and places", () => {
    expect(offerPrefill({ nights: 4, places: ["Arenal", "Manuel Antonio"] })).toEqual({ nights: 4, interests: "Places in the offer: Arenal, Manuel Antonio" });
    expect(offerPrefill({ nights: 4, places: [] })).toEqual({ nights: 4, interests: null });
    expect(offerPrefill({ nights: null, places: ["Osa"] })).toEqual({ nights: null, interests: "Places in the offer: Osa" });
    // An offer with neither changes nothing in the form.
    expect(offerPrefill({ nights: null, places: [] })).toBeNull();
    expect(offerPrefill(null)).toBeNull();
  });

  it("the prefilled values pass the request's own rules", () => {
    const p = offerPrefill({ nights: 4, places: ["Arenal"] })!;
    const r = requestSchema.safeParse({ client_key: "00000000-0000-4000-8000-000000000001", adults: "2", nights: String(p.nights), interests: p.interests, notes: "Sometime in spring.", source_kind: "offer", source_slug: "an-offer", source_title: "An offer" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).toMatchObject({ nights: 4, interests: "Places in the offer: Arenal", source_kind: "offer" });
  });
});

describe("a request started from a masterclass", () => {
  it("the form may say so", () => {
    const r = requestSchema.safeParse({ client_key: "00000000-0000-4000-8000-000000000001", adults: "2", notes: "Spring.", source_kind: "course", source_slug: "luxury-and-eco-luxury" });
    expect(r.success).toBe(true);
    expect(requestSchema.safeParse({ client_key: "00000000-0000-4000-8000-000000000001", adults: "2", notes: "Spring.", source_kind: "book" }).success).toBe(false);
  });

  it("the team reads “Started from the masterclass”, and an offer still reads “Requested from”", () => {
    const base = { destination: "Costa Rica", start_date: null, end_date: null, flexible_dates: false, adults: 2, children: 0, rooms: null, budget_per_person: null, departure_city: null, purpose: null, interests: null, notes: null };
    const course = Object.fromEntries(quoteRequestDetails({ ...base, source_kind: "course", source_title: "Luxury & Eco-Luxury" }));
    expect(course["Started from the masterclass"]).toBe("Luxury & Eco-Luxury");
    expect(course["Requested from"]).toBeUndefined();
    const offer = Object.fromEntries(quoteRequestDetails({ ...base, source_kind: "offer", source_title: "Green season" }));
    expect(offer["Requested from"]).toBe("Offer: Green season");
    expect(offer["Started from the masterclass"]).toBeUndefined();
  });
});

describe("what a FAM trip may carry", () => {
  it("everything is optional", () => {
    expect(famApplySchema.parse({ advisor_cost: "", apply_note: "", apply_deadline: "", spots: "", spots_left_note: "" })).toEqual({ advisor_cost: null, apply_note: null, apply_deadline: null, spots: null, spots_left_note: null });
    expect(famApplySchema.parse({})).toEqual({ advisor_cost: null, apply_note: null, apply_deadline: null, spots: null, spots_left_note: null });
  });

  it("accepts a full set and refuses what is out of range", () => {
    const v = famApplySchema.parse({ advisor_cost: " $1,200 per person, land only ", apply_note: "Active advisors.", apply_deadline: "2027-01-15", spots: "12", spots_left_note: "3 left" });
    expect(v).toEqual({ advisor_cost: "$1,200 per person, land only", apply_note: "Active advisors.", apply_deadline: "2027-01-15", spots: 12, spots_left_note: "3 left" });
    expect(famApplySchema.safeParse({ spots: "0" }).success).toBe(false);
    expect(famApplySchema.safeParse({ spots: "501" }).success).toBe(false);
    expect(famApplySchema.safeParse({ apply_deadline: "15/01/2027" }).success).toBe(false);
    expect(famApplySchema.safeParse({ advisor_cost: "x".repeat(161) }).success).toBe(false);
    expect(famApplySchema.safeParse({ spots_left_note: "x".repeat(81) }).success).toBe(false);
  });

  it("applications are open through the deadline day in Costa Rica, not the UTC day", () => {
    const trip = { apply_deadline: "2026-12-21" };
    // 23:59 on Dec 21 in Costa Rica is 05:59 UTC on Dec 22: still open.
    const lastMinute = new Date("2026-12-22T05:59:00Z");
    expect(hubToday(lastMinute)).toBe("2026-12-21");
    expect(famApplicationsOpen(trip, hubToday(lastMinute))).toBe(true);
    // Midnight in Costa Rica (06:00 UTC): closed.
    const midnight = new Date("2026-12-22T06:00:00Z");
    expect(hubToday(midnight)).toBe("2026-12-22");
    expect(famApplicationsOpen(trip, hubToday(midnight))).toBe(false);
    // The UTC day has already turned at 18:00 Costa Rica time; the deadline day has not ended.
    expect(famApplicationsOpen(trip, hubToday(new Date("2026-12-22T00:30:00Z")))).toBe(true);
    // The first minute of the deadline day, and the day before.
    expect(famApplicationsOpen(trip, hubToday(new Date("2026-12-21T06:00:00Z")))).toBe(true);
    expect(famApplicationsOpen(trip, "2026-12-20")).toBe(true);
    expect(famApplicationsOpen({ apply_deadline: null }, "2030-01-01")).toBe(true);
  });

  it("shows only what staff filled in", () => {
    const none = { advisor_cost: null, apply_note: null, apply_deadline: null, spots: null, spots_left_note: null };
    expect(famApplyFacts(none)).toEqual([]);
    expect(famSpotsLabel(none)).toBeNull();
    expect(famSpotsLabel({ spots: 12, spots_left_note: null })).toBe("12 spots");
    expect(famSpotsLabel({ spots: 1, spots_left_note: " 1 left " })).toBe("1 spot · 1 left");
    expect(famSpotsLabel({ spots: null, spots_left_note: "Almost full" })).toBe("Almost full");
    const full = { advisor_cost: "$1,200 per person, land only", apply_note: "Active advisors.", apply_deadline: "2027-01-15", spots: 12, spots_left_note: "3 left" };
    expect(famApplyFacts(full, "2027-01-15")).toEqual([
      ["Cost to you", "$1,200 per person, land only"],
      ["Who can apply", "Active advisors."],
      ["Apply by", "January 15, 2027"],
      ["Spots", "12 spots · 3 left"],
    ]);
    expect(Object.fromEntries(famApplyFacts(full, "2027-01-16"))["Apply by"]).toBe("Applications closed on January 15, 2027");
  });
});

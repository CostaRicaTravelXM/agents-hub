import { describe, expect, it } from "vitest";
import { quoteTimeline, waitingFor } from "@/lib/hub/quote-timeline";
import { addItinerary, draftFromHeld, emptyQuote, quoteProblem, quoteToSend, removeItinerary } from "@/lib/hub/quote-draft";
import { costaRicaInstant, costaRicaWhen, countdown, heldDocument, heldQuote, heldSaid, openFailures, tomorrowMorning, waitingNow, withHeldFiles, type Held } from "@/lib/hub/quote-held";
import { optionsSchema } from "@/lib/hub/quote-options";
import { proposalSchema } from "@/lib/hub/quote-request";

const e = (body: string, day: number) => ({ body, created_at: `2026-12-${String(day).padStart(2, "0")}T15:00:00Z` });
const line = (q: Partial<Parameters<typeof quoteTimeline>[0]>) => quoteTimeline({ status: "request", createdAt: "2026-12-01T15:00:00Z", statusChangedAt: null, events: [], ...q }).map((s) => `${s.label}:${s.state}${s.date ? `:${Number(s.date.slice(8, 10))}` : ""}`);

describe("the timeline of a request", () => {
  it("a new request: one step reached, the quote is next", () => {
    expect(line({ events: [e("Request sent to TravelXM.", 1)] })).toEqual(["Request:current:1", "Quoting:next", "Quoted:later", "Changes:later", "Accepted:later", "Deposit:later", "Booked:later", "Completed:later"]);
  });

  it("dates every finished step, with the changes that were asked for", () => {
    const events = [e("TravelXM sent the quote.", 3), e("Changes requested.", 5), e("TravelXM sent an updated quote (version 2).", 7), e("Quote accepted (version 2).", 9), e("TravelXM moved this to Deposit received.", 12)];
    expect(line({ status: "deposit_paid", events })).toEqual(["Request:done:1", "Quoting:skipped", "Quoted:done:7", "Changes:done:5", "Accepted:done:9", "Deposit:current:12", "Booked:next", "Completed:later"]);
    // With the new version waiting for an answer, the step after it is not ticked.
    expect(line({ status: "quoted", events: events.slice(0, 3) })).toEqual(["Request:done:1", "Quoting:skipped", "Quoted:current:7", "Changes:later", "Accepted:next", "Deposit:later", "Booked:later", "Completed:later"]);
  });

  it("passes over changes nobody asked for", () => {
    expect(line({ status: "accepted", events: [e("TravelXM sent the quote.", 3), e("Quote accepted (version 1).", 9)] }).slice(0, 6)).toEqual(["Request:done:1", "Quoting:skipped", "Quoted:done:3", "Changes:skipped", "Accepted:current:9", "Deposit:next"]);
  });

  it("forgets the later steps when the request was moved back", () => {
    const events = [e("TravelXM sent the quote.", 3), e("TravelXM moved this to Booked.", 9), e("TravelXM moved this to Request received.", 10)];
    expect(line({ status: "request", events })).toEqual(["Request:current:1", "Quoting:next", "Quoted:later", "Changes:later", "Accepted:later", "Deposit:later", "Booked:later", "Completed:later"]);
  });

  it("a version sent after acceptance moves nothing", () => {
    expect(line({ status: "accepted", events: [e("TravelXM sent the quote.", 3), e("Quote accepted (version 1).", 9), e("TravelXM sent an updated quote (version 2).", 11)] })[2]).toBe("Quoted:done:3");
  });

  it("uses the day the stage changed when the history does not say", () => {
    expect(line({ status: "deposit_paid", statusChangedAt: "2026-12-14T15:00:00Z", events: [e("Quote accepted (version 1).", 9)] })[5]).toBe("Deposit:current:14");
  });

  it("closed: what happened stays ticked, nothing is next", () => {
    expect(line({ status: "lost", closedFrom: "quoted", events: [e("TravelXM sent the quote.", 3), e("TravelXM closed this request.", 8)] })).toEqual(["Request:done:1", "Quoting:skipped", "Quoted:done:3", "Changes:later", "Accepted:later", "Deposit:later", "Booked:later", "Completed:later"]);
  });

  it("quoting: between the request and the quote, with its day, and it stays ticked once the quote is out", () => {
    const quotingSince = "2026-12-02T15:00:00Z";
    expect(line({ quotingSince }).slice(0, 4)).toEqual(["Request:done:1", "Quoting:current:2", "Quoted:next", "Changes:later"]);
    expect(line({ quotingSince, status: "quoted", events: [e("TravelXM sent the quote.", 3)] }).slice(0, 3)).toEqual(["Request:done:1", "Quoting:done:2", "Quoted:current:3"]);
    expect(line({ quotingSince, status: "cancelled", closedFrom: "request" }).slice(0, 3)).toEqual(["Request:done:1", "Quoting:done:2", "Quoted:later"]);
  });

  it("completed: every step is done", () => {
    expect(line({ status: "completed", events: [e("TravelXM moved this to Completed.", 20)] }).at(-1)).toBe("Completed:done:20");
  });
});

describe("who is being waited for", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const base = { status: "request" as const, staffUnread: true, waitingSince: ago(0.5), sentAt: null, now };
  it("ages from calm to amber to red, sooner for us than for the advisor", () => {
    expect(waitingFor(base)).toMatchObject({ who: "us", tone: "neutral", text: "Waiting for us · today" });
    expect(waitingFor({ ...base, waitingSince: ago(1) })).toMatchObject({ tone: "warning", text: "Waiting for us · 1 day" });
    expect(waitingFor({ ...base, waitingSince: ago(3.2) })).toMatchObject({ tone: "danger", text: "Waiting for us · 3 days" });
    const sent = { ...base, status: "quoted" as const, staffUnread: false };
    expect(waitingFor({ ...sent, sentAt: ago(2) })).toMatchObject({ who: "advisor", tone: "neutral" });
    expect(waitingFor({ ...sent, sentAt: ago(5) })).toMatchObject({ tone: "warning", text: "Waiting for the advisor · 5 days" });
    expect(waitingFor({ ...sent, sentAt: ago(7) })).toMatchObject({ tone: "danger" });
  });
  it("while we are quoting, an answered advisor is not who we wait for", () => {
    expect(waitingFor({ ...base, quoting: true })).toMatchObject({ who: "us" });
    expect(waitingFor({ ...base, quoting: true, staffUnread: false, sentAt: ago(5) })).toBeNull();
  });
  it("says nothing when nobody is being waited for", () => {
    expect(waitingFor({ ...base, status: "lost" })).toBeNull();
    expect(waitingFor({ ...base, status: "deposit_paid", staffUnread: false, sentAt: ago(9) })).toBeNull();
  });
});

const held = (h: Partial<Held>) => ({ id: 1, kind: "message", args: {}, state: "held", scheduled: false, tells: true, ...h }) as Held;

describe("what waits to be sent", () => {
  it("names each kind in plain words", () => {
    expect(heldSaid(held({ kind: "options", args: { options: [{ name: "a" }, { name: "b" }, { name: "c" }] } }))).toBe("Quote sent with 3 itineraries.");
    expect(heldSaid(held({ kind: "status", args: { status: "booked" } }))).toBe("Moved to Booked.");
    expect(heldSaid(held({ kind: "close", args: { kind: "not_now" } }))).toBe("Closed: Not now.");
  });
  it("hides the first notice of a new request behind the quote that goes with it", () => {
    const created = held({ id: 1, kind: "created" });
    expect(waitingNow([created])).toEqual([created]);
    expect(waitingNow([created, held({ id: 2, kind: "proposal" }), held({ id: 3, scheduled: true })]).map((h) => h.id)).toEqual([2]);
  });
  it("counts down in minutes and seconds", () => {
    expect([countdown(272_000), countdown(9_100), countdown(-5)]).toEqual(["4:32", "0:10", "0:00"]);
  });
  it("tomorrow at 8 is Costa Rica's tomorrow", () => {
    // 11 pm on the 22nd in Costa Rica is already the 23rd in UTC.
    expect(tomorrowMorning(new Date("2026-12-23T05:00:00Z"))).toBe("2026-12-23T14:00:00.000Z");
    expect(costaRicaInstant("2026-12-24", "17:30")).toBe("2026-12-24T23:30:00.000Z");
    expect(costaRicaInstant("", "17:30")).toBeNull();
    expect(costaRicaWhen("2026-12-24T14:00:00Z")).toMatch(/^Thu, Dec 24, 8:00\sAM$/);
  });
  it("a failure stops showing once the same thing was sent again", () => {
    const failed = held({ id: 1, state: "failed", kind: "proposal" });
    expect(openFailures([failed, held({ id: 2, kind: "message", state: "released" })])).toEqual([failed]);
    expect(openFailures([failed, held({ id: 2, kind: "proposal", state: "held" })])).toEqual([]);
  });
});

describe("documents of a quote not sent yet", () => {
  const pdf = (name: string) => ({ file_path: `quotes/${name}.pdf`, file_name: `${name}.pdf` });
  const one = { id: 7, kind: "proposal", args: { ...pdf("one"), total_price: 10 }, created_at: "2026-12-01T00:00:00Z" } as unknown as Held;
  const two = { id: 8, kind: "options", args: { shared: null, options: [{ name: "A", ...pdf("a") }, { name: "B", url: "https://example.com/b" }] }, created_at: "2026-12-01T00:00:00Z" } as unknown as Held;
  it("reads the path from the held action, never one that is not there", () => {
    expect(heldDocument(one, null)?.file_path).toBe("quotes/one.pdf");
    expect(heldDocument(one, 0)).toBeNull();
    expect(heldDocument(two, null)).toBeNull();
    expect(heldDocument(two, 0)?.file_path).toBe("quotes/a.pdf");
    expect(heldDocument(two, 5)).toBeNull();
  });
  it("links a PDF to the held action, and leaves a pasted link alone", () => {
    expect(heldQuote(one, 3).proposal).toMatchObject({ version: 3, total_price: 10, href: "/api/admin/quotes/held/7/file" });
    expect(heldQuote(two, 1).options.map((o) => ("href" in o ? o.href : o.url))).toEqual(["/api/admin/quotes/held/8/file?option=0", "https://example.com/b"]);
  });
  it("in a preview, matches each new version with its held quote in order", () => {
    const p = (id: number, version: number, file_path: string | null) => ({ id, version, file_path });
    const res = withHeldFiles([p(92, 3, null), p(5, 1, "quotes/sent.pdf"), p(91, 2, "quotes/one.pdf")], [{ proposal_id: 92, position: 1, file_path: "quotes/a.pdf" }], [5], [one, two]);
    expect(res.proposals.map((x) => ("href" in x ? x.href : null))).toEqual([null, null, "/api/admin/quotes/held/7/file"]);
    expect(res.options[0]).toMatchObject({ href: "/api/admin/quotes/held/8/file?option=0" });
  });
});

describe("the quote form, one to four itineraries", () => {
  const link = { mode: "link" as const, file: null, url: "https://example.com/a" };
  it("one itinerary is the plain quote", () => {
    const d = emptyQuote();
    expect(quoteProblem(d)).toBe("Upload the PDF first.");
    const ready = { ...d, valid: "2027-01-05", note: "Hello", items: [{ ...d.items[0], ...link, total: "9800" }] };
    expect(quoteProblem(ready)).toBeNull();
    const out = quoteToSend(ready);
    expect(out.kind).toBe("proposal");
    expect(proposalSchema.parse(out.input)).toMatchObject({ url: "https://example.com/a", total_price: 9800, valid_until: "2027-01-05", note: "Hello" });
  });
  it("two or more are options, each with a name and a document, or one document for all", () => {
    let d = addItinerary({ ...emptyQuote(), items: [{ ...emptyQuote().items[0], ...link, name: "Arenal" }] });
    expect(d.items.map((i) => i.id)).toEqual([1, 2]);
    expect(quoteProblem(d)).toBe("Give itinerary 2 a short name.");
    d = { ...d, items: [d.items[0], { ...d.items[1], name: "Osa" }] };
    expect(quoteProblem(d)).toBe("Add the document for itinerary 2.");
    const shared = { ...d, oneDoc: true, shared: link };
    expect(quoteProblem(shared)).toBeNull();
    const out = quoteToSend(shared);
    expect(out.kind).toBe("options");
    expect(optionsSchema.parse(out.input)).toMatchObject({ shared: { url: link.url }, options: [{ name: "Arenal", url: null }, { name: "Osa", url: null }] });
    // Back to one: the shared document is now its own.
    expect(removeItinerary(shared, 2)).toMatchObject({ oneDoc: false, items: [{ name: "Arenal", url: link.url }] });
  });
  it("an undone quote comes back as it was", () => {
    expect(draftFromHeld({ file_path: "quotes/x.pdf", file_name: "x.pdf", file_size: 10, total_price: 0, valid_until: null, note: null })).toMatchObject({ valid: "", items: [{ mode: "file", file: { key: "quotes/x.pdf", name: "x.pdf", size: 10 }, total: "0" }] });
    expect(draftFromHeld({ options: [{ name: "A", url: "https://a.co", total_price: 5 }, { name: "B", url: "https://b.co" }], shared: null, note: "n" })).toMatchObject({ note: "n", oneDoc: false, items: [{ id: 1, name: "A", mode: "link", total: "5" }, { id: 2, name: "B", total: "" }] });
  });
});

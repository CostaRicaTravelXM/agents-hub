import { describe, expect, it } from "vitest";
import { DIGEST_LIST_MAX, buildDeskDigest, countsText, deskEmailOf, deskEmailPayload, digestDue, digestSubject, hourLabel, nextDigestLabel, readDigestSettings, renderDeskDigestHtml, renderDeskDigestText, waitedText, type DeskRow } from "@/lib/hub/quote-desk";

/** A moment in Costa Rica (UTC-6, no daylight saving) as a real instant. */
const cr = (day: string, time: string) => new Date(`${day}T${time}:00-06:00`);
const ON = { enabled: true, hour: 8 };

// December 2026: the 18th is a Friday, the 21st a Monday.
describe("should the morning email leave now", () => {
  it("leaves on a working day from 8:00 Costa Rica time, not a minute before", () => {
    expect(digestDue(cr("2026-12-21", "07:59"), ON, "2026-12-18")).toMatchObject({ send: false, reason: "too_early", day: "2026-12-21" });
    expect(digestDue(cr("2026-12-21", "08:00"), ON, "2026-12-18")).toMatchObject({ send: true, reason: "due", day: "2026-12-21" });
  });

  it("sends nothing on Saturday or Sunday, so Monday covers the weekend", () => {
    expect(digestDue(cr("2026-12-18", "20:30"), ON, "2026-12-18")).toMatchObject({ send: false, reason: "already" });
    expect(digestDue(cr("2026-12-19", "08:00"), ON, "2026-12-18")).toMatchObject({ send: false, reason: "weekend" });
    expect(digestDue(cr("2026-12-19", "15:00"), ON, "2026-12-18")).toMatchObject({ send: false, reason: "weekend" });
    expect(digestDue(cr("2026-12-20", "08:00"), ON, "2026-12-18")).toMatchObject({ send: false, reason: "weekend" });
    expect(digestDue(cr("2026-12-20", "23:59"), ON, "2026-12-18")).toMatchObject({ send: false, reason: "weekend" });
    expect(digestDue(cr("2026-12-21", "08:00"), ON, "2026-12-18").send).toBe(true);
  });

  it("goes by Costa Rica's day, not the server's", () => {
    // Friday 7 pm in Costa Rica is already Saturday in UTC: still Friday's email.
    expect(digestDue(new Date("2026-12-19T01:00:00Z"), ON, null)).toMatchObject({ send: true, day: "2026-12-18" });
    // Sunday 11 pm in Costa Rica is Monday in UTC: still the weekend.
    expect(digestDue(new Date("2026-12-21T05:00:00Z"), ON, null)).toMatchObject({ send: false, reason: "weekend" });
    // Monday 8 am Costa Rica is 14:00 UTC.
    expect(digestDue(new Date("2026-12-21T13:59:59Z"), ON, null).send).toBe(false);
    expect(digestDue(new Date("2026-12-21T14:00:00Z"), ON, null).send).toBe(true);
  });

  it("a late job still sends today's, and never yesterday's", () => {
    expect(digestDue(cr("2026-12-21", "16:45"), ON, "2026-12-18")).toMatchObject({ send: true, day: "2026-12-21" });
    // The job missed all of Monday: on Tuesday before 8 nothing is sent, and at 8 it is Tuesday's.
    expect(digestDue(cr("2026-12-22", "00:10"), ON, "2026-12-18")).toMatchObject({ send: false, reason: "too_early", day: "2026-12-22" });
    expect(digestDue(cr("2026-12-22", "08:15"), ON, "2026-12-18")).toMatchObject({ send: true, day: "2026-12-22" });
  });

  it("a second run the same day sends nothing", () => {
    expect(digestDue(cr("2026-12-21", "08:00"), ON, "2026-12-21")).toMatchObject({ send: false, reason: "already" });
    expect(digestDue(cr("2026-12-21", "08:15"), ON, "2026-12-21").send).toBe(false);
    expect(digestDue(cr("2026-12-21", "23:59"), ON, "2026-12-21").send).toBe(false);
    expect(digestDue(cr("2026-12-22", "08:00"), ON, "2026-12-21").send).toBe(true);
  });

  it("switched off, nothing leaves at any time", () => {
    for (const time of ["07:00", "08:00", "12:00", "23:00"]) expect(digestDue(cr("2026-12-21", time), { enabled: false, hour: 8 }, null)).toMatchObject({ send: false, reason: "off" });
  });

  it("follows the hour when it is changed", () => {
    expect(digestDue(cr("2026-12-21", "08:30"), { enabled: true, hour: 10 }, null)).toMatchObject({ send: false, reason: "too_early" });
    expect(digestDue(cr("2026-12-21", "10:00"), { enabled: true, hour: 10 }, null).send).toBe(true);
    expect(digestDue(cr("2026-12-21", "06:00"), { enabled: true, hour: 6 }, null).send).toBe(true);
    // Moved earlier after today's email went out: no second email.
    expect(digestDue(cr("2026-12-21", "09:00"), { enabled: true, hour: 6 }, "2026-12-21").send).toBe(false);
  });

  it("reads the settings with on and 8 as the default", () => {
    expect(readDigestSettings(null)).toEqual({ enabled: true, hour: 8 });
    expect(readDigestSettings({ digest_enabled: false, digest_hour: 10 })).toEqual({ enabled: false, hour: 10 });
    expect(readDigestSettings({ digest_enabled: true, digest_hour: 99 })).toEqual({ enabled: true, hour: 8 });
    expect([hourLabel(0), hourLabel(8), hourLabel(12), hourLabel(14)]).toEqual(["12:00 am", "8:00 am", "12:00 pm", "2:00 pm"]);
  });

  it("says when the next one leaves", () => {
    expect(nextDigestLabel(cr("2026-12-21", "07:00"), ON, "2026-12-18")).toBe("today at 8:00 am");
    expect(nextDigestLabel(cr("2026-12-21", "09:00"), ON, "2026-12-21")).toBe("tomorrow at 8:00 am");
    expect(nextDigestLabel(cr("2026-12-18", "09:00"), ON, "2026-12-18")).toBe("Monday at 8:00 am");
    expect(nextDigestLabel(cr("2026-12-19", "09:00"), ON, "2026-12-18")).toBe("Monday at 8:00 am");
    expect(nextDigestLabel(cr("2026-12-21", "09:00"), ON, "2026-12-18")).toBe("within 15 minutes");
    expect(nextDigestLabel(cr("2026-12-21", "09:00"), { enabled: false, hour: 8 }, null)).toBeNull();
  });
});

const NOW = cr("2026-12-21", "08:00");
let nextId = 100;
const row = (section: string, over: Partial<DeskRow> = {}): DeskRow => ({ section, quote_id: nextId++, title: `Trip ${nextId}`, ref: `Request #${nextId}`, advisor_name: "Ada Advisor", advisor_email: "ada@agency.test", status: "request", since: null, due_on: null, amount: null, owner_id: null, owner_name: null, ...over });

describe("what the morning email lists", () => {
  it("says how long a request has waited, in Costa Rica days", () => {
    expect(waitedText("2026-12-21T13:00:00Z", NOW)).toBe("since today");
    expect(waitedText("2026-12-20T20:00:00Z", NOW)).toBe("since yesterday");
    expect(waitedText("2026-12-18T16:00:00Z", NOW)).toBe("3 days, since Friday");
    // 9 pm Thursday in Costa Rica is Friday in UTC: it still counts from Thursday.
    expect(waitedText("2026-12-18T03:00:00Z", NOW)).toBe("4 days, since Thursday");
    expect(waitedText("2026-12-09T16:00:00Z", NOW)).toBe("12 days, since Dec 9");
  });

  it("sorts the rows into five lists, each in order of urgency", () => {
    const d = buildDeskDigest(
      [
        row("first_answer", { title: "Newer", since: "2026-12-20T20:00:00Z" }),
        row("first_answer", { title: "Oldest", since: "2026-12-18T16:00:00Z" }),
        row("advisor_replied", { title: "Replied", since: "2026-12-21T13:00:00Z", owner_id: "u1", owner_name: "Ana" }),
        row("expiring", { title: "Expires soon", due_on: "2026-12-23", status: "quoted" }),
        row("expired", { title: "Expired", due_on: "2026-12-15", status: "quoted" }),
        row("balance_due", { title: "Balance", due_on: "2026-12-24", amount: 3200, status: "deposit_paid" }),
        row("deposit_due", { title: "Deposit late", due_on: "2026-12-19", amount: 500.5, status: "accepted" }),
        row("follow_up", { title: "Weekend follow-up", due_on: "2026-12-19", status: "lost" }),
        row("follow_up", { title: "Today follow-up", due_on: "2026-12-21", status: "lost" }),
      ],
      NOW,
    );
    expect(d.day).toBe("2026-12-21");
    expect(d.sections.map((s) => s.key)).toEqual(["first_answer", "advisor_replied", "expiring", "payments", "follow_up"]);
    const titles = (k: string) => d.sections.find((s) => s.key === k)!.lines.map((l) => l.title);
    expect(titles("first_answer")).toEqual(["Oldest", "Newer"]);
    expect(titles("expiring")).toEqual(["Expired", "Expires soon"]);
    expect(titles("payments")).toEqual(["Deposit late", "Balance"]);
    // Monday's email carries the weekend's follow-ups.
    expect(titles("follow_up")).toEqual(["Weekend follow-up", "Today follow-up"]);
    const details = Object.fromEntries(d.sections.flatMap((s) => s.lines.map((l) => [l.title, l.detail])));
    expect(details).toMatchObject({
      Oldest: "waiting 3 days, since Friday",
      Replied: "waiting since today",
      "Expires soon": "expires in 2 days (Dec 23)",
      Expired: "expired Dec 15, not renewed",
      "Deposit late": "Deposit of $500.50 overdue since Dec 19",
      Balance: "Balance of $3,200 due in 3 days (Dec 24)",
      "Weekend follow-up": "follow-up date was Dec 19",
      "Today follow-up": "follow-up date is today",
    });
    expect(d.counts).toEqual({ first_answer: 2, advisor_replied: 1, expiring: 2, payments: 2, follow_up: 2 });
    expect(d.total).toBe(9);
    expect(d.sections[0].lines[0].href).toMatch(/^\/admin\/quotes\/\d+$/);
  });

  it("puts requests nobody owns first in each list", () => {
    const d = buildDeskDigest(
      [
        row("first_answer", { title: "Owned, oldest", since: "2026-12-14T16:00:00Z", owner_id: "u1", owner_name: "Ana" }),
        row("first_answer", { title: "Nobody, newer", since: "2026-12-20T16:00:00Z" }),
        row("first_answer", { title: "Nobody, older", since: "2026-12-17T16:00:00Z" }),
        row("deposit_due", { title: "Owned payment", due_on: "2026-12-18", owner_id: "u2", owner_name: "Luis" }),
        row("deposit_due", { title: "Nobody payment", due_on: "2026-12-22" }),
      ],
      NOW,
    );
    expect(d.sections[0].lines.map((l) => [l.title, l.owner])).toEqual([["Nobody, older", null], ["Nobody, newer", null], ["Owned, oldest", "Ana"]]);
    expect(d.sections[3].lines.map((l) => l.title)).toEqual(["Nobody payment", "Owned payment"]);
  });

  it("cuts a list at 25 lines and says how many more there are", () => {
    const many = Array.from({ length: 37 }, (_, i) => row("first_answer", { title: `Waiting ${i}`, since: new Date(Date.parse("2026-12-01T12:00:00Z") + i * 3_600_000).toISOString() }));
    const d = buildDeskDigest([...many, row("follow_up", { due_on: "2026-12-21" })], NOW);
    const list = d.sections[0];
    expect(DIGEST_LIST_MAX).toBe(25);
    expect(list.lines).toHaveLength(25);
    expect(list.total).toBe(37);
    expect(list.more).toBe(12);
    expect(list.moreHref).toBe("/admin/quotes?show=unanswered");
    expect(list.lines[0].title).toBe("Waiting 0");
    expect(d.sections[4]).toMatchObject({ total: 1, more: 0 });
    // The counts are of everything, not of what is shown.
    expect(d.counts.first_answer).toBe(37);
    const email = deskEmailOf(deskEmailPayload(d))!;
    const html = renderDeskDigestHtml(email, "https://hub.test/");
    expect(html).toContain('<a href="https://hub.test/admin/quotes?show=unanswered"');
    expect(html).toContain("and 12 more");
    expect(html.match(/Waiting \d+</g)).toHaveLength(25);
    expect(renderDeskDigestText(email, "https://hub.test")).toContain("and 12 more: https://hub.test/admin/quotes?show=unanswered");
  });

  it("puts the counts in the subject", () => {
    const d = buildDeskDigest([row("first_answer", { since: "2026-12-20T20:00:00Z" }), row("first_answer", { since: "2026-12-20T20:00:00Z" }), row("advisor_replied", { since: "2026-12-20T20:00:00Z" }), row("expiring", { due_on: "2026-12-22" })], NOW);
    expect(digestSubject(d)).toBe("Quotes today: 3 waiting for us, 1 expiring");
    expect(countsText({ payments: 1, follow_up: 2 })).toBe("1 payment due, 2 to follow up");
    expect(countsText({ first_answer: 1, expiring: 2, payments: 3, follow_up: 4 })).toBe("1 waiting for us, 2 expiring, 3 payments due, 4 to follow up");
    expect(countsText(null)).toBe("");
  });

  it("an empty day has nothing to send", () => {
    const d = buildDeskDigest([], NOW);
    expect(d.total).toBe(0);
    expect(d.sections.every((s) => s.lines.length === 0)).toBe(true);
    expect(digestSubject(d)).toBe("Quotes today: nothing waiting");
    expect(deskEmailPayload(d).desk_digest.sections).toEqual([]);
  });

  it("renders links to each request, the advisor, the wait and the owner, safely", () => {
    const d = buildDeskDigest(
      [
        row("first_answer", { quote_id: 41, title: "Honeymoon <b>Arenal</b>", ref: "Booking-0041", since: "2026-12-18T16:00:00Z", advisor_name: "Ada & Co" }),
        row("advisor_replied", { quote_id: 42, title: "Family trip", since: "2026-12-20T20:00:00Z", owner_id: "u1", owner_name: "Ana" }),
      ],
      NOW,
    );
    const payload = deskEmailPayload(d);
    // What is queued survives a round trip through the database as JSON.
    const email = deskEmailOf(JSON.parse(JSON.stringify(payload)))!;
    const html = renderDeskDigestHtml(email, "https://hub.test");
    expect(html).toContain("Quotes today, Monday, December 21");
    expect(html).toContain('href="https://hub.test/admin/quotes/41"');
    expect(html).toContain('href="https://hub.test/admin/quotes/42"');
    expect(html).toContain("Honeymoon &lt;b&gt;Arenal&lt;/b&gt;");
    expect(html).not.toContain("<b>Arenal</b>");
    expect(html).toContain("Ada &amp; Co · waiting 3 days, since Friday");
    expect(html).toContain("Nobody yet · Booking-0041");
    expect(html).toContain("Owner: Ana");
    expect(html).toContain("Waiting for our first answer (1)");
    // Lists with nothing in them are left out.
    expect(html).not.toContain("Follow up today");
    expect(html).not.toContain("This is a test");
    // No font below 15px anywhere in the email.
    expect([...html.matchAll(/font-size:(\d+)px/g)].every((m) => Number(m[1]) >= 15)).toBe(true);
    const text = renderDeskDigestText(email, "https://hub.test");
    expect(text).toContain("WAITING FOR OUR FIRST ANSWER (1)");
    expect(text).toContain("https://hub.test/admin/quotes/41");
    expect(text).toContain("Owner: Ana");
    expect(renderDeskDigestHtml(deskEmailOf(deskEmailPayload(d, { test: true }))!, "https://hub.test")).toContain("This is a test, sent only to you.");
  });

  it("reads only its own payload, and never lets a queued link leave Admin", () => {
    expect(deskEmailOf({ heading: "Your quote is ready", href: "/quotes/3" })).toBeNull();
    expect(deskEmailOf(null)).toBeNull();
    const email = deskEmailOf({ desk_digest: { day: "2026-12-21", sections: [{ key: "first_answer", title: "T", total: 1, more: 4, moreHref: "https://evil.test/", lines: [{ quoteId: 7, title: "X", ref: "R", advisor: "A", owner: null, href: "https://evil.test/x", detail: "d" }] }] } })!;
    expect(email.sections[0].moreHref).toBe("/admin/quotes");
    expect(email.sections[0].lines[0].href).toBe("/admin/quotes/7");
  });
});

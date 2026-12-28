import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The same stand-in for the service client as quote-sync.test.ts: reads answer with the rows set for a table, writes are kept. */
const db = vi.hoisted(() => ({
  rpc: vi.fn(),
  rows: {} as Record<string, unknown>,
  updates: [] as { table: string; values: Record<string, unknown> }[],
}));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    rpc: db.rpc,
    from: (table: string) => {
      let write = false;
      const builder: Record<string, unknown> = new Proxy(
        {},
        {
          get(_t, prop: string) {
            if (prop === "then") return (resolve: (v: unknown) => void) => resolve({ data: write ? null : (db.rows[table] ?? null), error: null });
            return (...args: unknown[]) => {
              if (prop === "update" || prop === "insert") {
                write = true;
                db.updates.push({ table, values: args[0] as Record<string, unknown> });
              }
              return builder;
            };
          },
        },
      );
      return builder;
    },
  }),
}));

import { HOW_TO_PAY, afterSchema, afterSteps, hasAfterStage, usd, type QuoteAfter } from "@/lib/hub/quote-after";
import {
  ADVISOR_CLOSE_REASONS,
  CLOSE_REASONS,
  advisorCloseSchema,
  advisorClosedLine,
  canReopen,
  closeSummary,
  followUpDue,
  staffCloseKinds,
  staffCloseSchema,
  staffCloseTransition,
  tellAdvisorByDefault,
} from "@/lib/hub/quote-closing";
import { readPayload, renderNotificationHtml, renderNotificationText } from "@/lib/hub/email-templates";
import { bookingAmount, optionHref, optionSummary, optionsSchema, optionsView, type QuoteOption } from "@/lib/hub/quote-options";
import { QUOTE_STATUSES, zohoStage, type QuoteStatus } from "@/lib/hub/quote-stages";
import { syncQuote } from "@/lib/hub/quote-sync";
import { resetZohoToken } from "@/lib/zoho/client";

const opt = (name: string, over: Record<string, unknown> = {}) => ({ name, total_price: "4200", url: `https://docs.test/${encodeURIComponent(name)}`, ...over });
const issues = (r: { success: boolean; error?: { issues: { message: string }[] } }) => (r.success ? [] : r.error!.issues.map((i) => i.message));

describe("a quote with options: what the team may send", () => {
  it("takes two, three or four options", () => {
    for (const n of [2, 3, 4]) expect(optionsSchema.safeParse({ options: Array.from({ length: n }, (_, i) => opt(`Option ${i + 1}`)) }).success).toBe(true);
  });

  it("refuses one option (that is a single quote) and five", () => {
    expect(issues(optionsSchema.safeParse({ options: [opt("Only")] }))).toContain("Add at least two options, or send a single quote");
    expect(issues(optionsSchema.safeParse({ options: ["A", "B", "C", "D", "E"].map((n) => opt(n)) }))).toContain("A quote has at most four options");
  });

  it("needs a name on every option, each its own", () => {
    expect(issues(optionsSchema.safeParse({ options: [opt("Beach"), opt("  ")] }))).toContain("Give each option a short name");
    expect(issues(optionsSchema.safeParse({ options: [opt("Beach"), opt(" beach ")] }))).toContain("Two options have the same name. Give each its own.");
    expect(issues(optionsSchema.safeParse({ options: [opt("A"), opt("x".repeat(81))] }))).toContain("Keep the name under 80 characters");
  });

  it("treats a total like the total of a single quote: optional, never negative, digits only", () => {
    const ok = optionsSchema.parse({ options: [opt("A", { total_price: "" }), opt("B", { total_price: "3900.50" })] });
    expect(ok.options.map((o) => o.total_price)).toEqual([null, 3900.5]);
    expect(issues(optionsSchema.safeParse({ options: [opt("A", { total_price: "-1" }), opt("B")] }))).toContain("Enter the total in US dollars, digits only");
    expect(issues(optionsSchema.safeParse({ options: [opt("A", { total_price: "four thousand" }), opt("B")] }))).toContain("Enter the total in US dollars, digits only");
  });

  it("needs a document for each option, unless one document holds them all", () => {
    expect(issues(optionsSchema.safeParse({ options: [opt("A"), opt("B", { url: "" })] }))).toContain("Add the document for option 2, or use one document for all options");
    const shared = optionsSchema.safeParse({ options: [opt("A", { url: "" }), opt("B", { url: "" })], shared: { url: "https://docs.test/all" } });
    expect(shared.success).toBe(true);
    // An empty "one document for all" is the same as none.
    expect(optionsSchema.safeParse({ options: [opt("A", { url: "" }), opt("B", { url: "" })], shared: { url: "" } }).success).toBe(false);
    expect(issues(optionsSchema.safeParse({ options: [opt("A", { url: "http://plain.test/a" }), opt("B")] }))).toContain("Paste the full link, starting with https://");
  });

  it("keeps the note of an option to one line", () => {
    expect(issues(optionsSchema.safeParse({ options: [opt("A", { note: "n".repeat(201) }), opt("B")] }))).toContain("Keep the note to one line (200 characters)");
  });
});

describe("how options are shown", () => {
  const o = (id: number, position: number, over: Partial<QuoteOption> = {}): QuoteOption => ({ id, proposal_id: 7, position, name: `Option ${position}`, total_price: 1000 * position, url: null, file_path: null, file_name: null, note: null, ...over });

  it("names an option with its total wherever it is repeated", () => {
    expect(optionSummary({ name: "Arenal + Guanacaste", total_price: 4200 })).toBe("Arenal + Guanacaste, $4,200");
    expect(optionSummary({ name: "Caribbean", total_price: 3900.5 })).toBe("Caribbean, $3,900.50");
    expect(optionSummary({ name: "Osa", total_price: null })).toBe("Osa");
  });

  it("opens an option's own PDF through the version's file route, and a link as it is", () => {
    expect(optionHref(o(71, 1, { file_path: "quote/q1/a.pdf" }))).toBe("/api/hub/quotes/proposals/7/file?option=71");
    expect(optionHref(o(71, 1, { file_path: "quote/q1/a.pdf" }), "/quote-link/proposals")).toBe("/quote-link/proposals/7/file?option=71");
    expect(optionHref(o(72, 2, { url: "https://docs.test/b" }))).toBe("https://docs.test/b");
    expect(optionHref(o(73, 3))).toBeNull();
  });

  it("gives a page the latest version's options in order, their shared document, and the accepted option in words", () => {
    const proposals = [{ id: 7, url: "https://docs.test/all", file_path: null }, { id: 6, url: "https://docs.test/old", file_path: null }];
    const view = optionsView(proposals, [o(72, 2), o(71, 1), o(61, 1, { proposal_id: 6 })], 72);
    expect(view.latest.map((x) => x.id)).toEqual([71, 72]);
    expect(view.shared).toEqual({ href: "https://docs.test/all", isFile: false });
    expect(view.acceptedLabel).toBe("Option 2, $2,000");
  });

  it("shows no shared document when the options have their own, and nothing extra for a single quote", () => {
    expect(optionsView([{ id: 7, url: "https://docs.test/a", file_path: null }], [o(71, 1, { url: "https://docs.test/a" }), o(72, 2, { url: "https://docs.test/b" })], null).shared).toBeNull();
    expect(optionsView([{ id: 7, url: "https://docs.test/a", file_path: null }], [], null)).toEqual({ latest: [], shared: null, acceptedLabel: null });
  });

  it("still names the accepted option after a later version was sent", () => {
    expect(optionsView([{ id: 8, url: "https://docs.test/revised", file_path: null }], [o(72, 2)], 72)).toMatchObject({ latest: [], acceptedLabel: "Option 2, $2,000" });
  });
});

describe("after acceptance: what the team may record", () => {
  const schema = afterSchema("2027-03-01");

  it("lets every field stay empty, and suggests no amount", () => {
    expect(schema.parse({})).toEqual({ deposit_amount: null, deposit_due: null, deposit_received_on: null, balance_amount: null, balance_due: null, balance_received_on: null, booking_number: null, note: null });
    expect(schema.parse({ deposit_amount: "", deposit_due: "", booking_number: "  " })).toMatchObject({ deposit_amount: null, deposit_due: null, booking_number: null });
  });

  it("reads amounts and dates", () => {
    expect(schema.parse({ deposit_amount: "1260", deposit_due: "2027-03-03", balance_amount: "2940.50", balance_due: "2027-05-01", booking_number: " TXM-88 " })).toMatchObject({
      deposit_amount: 1260, deposit_due: "2027-03-03", balance_amount: 2940.5, balance_due: "2027-05-01", booking_number: "TXM-88",
    });
  });

  it("refuses a negative amount, a date that is not one, and a payment received in the future", () => {
    expect(issues(schema.safeParse({ deposit_amount: "-5" }))).toContain("Enter the amount in US dollars, digits only");
    expect(issues(schema.safeParse({ balance_due: "next week" }))).toContain("Choose a date");
    expect(issues(schema.safeParse({ deposit_received_on: "2027-03-03" }))).toContain("A payment cannot be received on a date still to come");
    // It can already be tomorrow where the payment was made.
    expect(schema.safeParse({ deposit_received_on: "2027-03-02" }).success).toBe(true);
  });

  it("refuses a booking number or a note that is too long", () => {
    expect(issues(schema.safeParse({ booking_number: "x".repeat(61) }))).toContain("Keep the booking number under 60 characters");
    expect(issues(schema.safeParse({ note: "x".repeat(501) }))).toContain("Keep the note under 500 characters");
  });

  it("exists from acceptance on, and in no stage before it", () => {
    expect(QUOTE_STATUSES.filter(hasAfterStage)).toEqual(["accepted", "deposit_paid", "booked", "completed"]);
  });
});

describe("after acceptance: what the advisor reads", () => {
  const none: QuoteAfter = { deposit_amount: null, deposit_due: null, deposit_received_on: null, balance_amount: null, balance_due: null, balance_received_on: null, booking_number: null, note: null };

  it("shows nothing until something is recorded, and never how to pay beyond one line", () => {
    expect(afterSteps(null, "2027-03-01")).toEqual([]);
    expect(afterSteps(none, "2027-03-01")).toEqual([]);
    expect(HOW_TO_PAY).toBe("Nothing is paid in the Hub. Our team will email you the payment details.");
  });

  it("lists the steps in order, with their dates", () => {
    const steps = afterSteps({ ...none, deposit_amount: 1260, deposit_due: "2027-03-03", balance_amount: 2940, balance_due: "2027-05-01", booking_number: "TXM-88", note: "Flights are not included." }, "2027-03-01");
    expect(steps.map((s) => [s.key, s.text, s.state])).toEqual([
      ["deposit", "Deposit of $1,260 due by March 3, 2027", "due"],
      ["balance", "Balance of $2,940 due by May 1, 2027", "due"],
      ["booking", "Booking number TXM-88", "info"],
      ["note", "Flights are not included.", "info"],
    ]);
  });

  it("says when a payment arrived, and stays calm about a date that has passed", () => {
    const steps = afterSteps({ ...none, deposit_amount: 1260, deposit_due: "2027-03-03", deposit_received_on: "2027-03-02", balance_amount: 2940, balance_due: "2027-03-10" }, "2027-03-12");
    expect(steps[0]).toMatchObject({ text: "Deposit of $1,260 received on March 2, 2027", state: "done" });
    expect(steps[1]).toMatchObject({ text: "Balance of $2,940 due by March 10, 2027", state: "overdue" });
    expect(steps[1].detail).toContain("If it is already paid, there is nothing to do");
  });

  it("copes with an amount with no date, and a date with no amount", () => {
    expect(afterSteps({ ...none, deposit_amount: 500 }, "2027-03-01")[0]).toMatchObject({ text: "Deposit of $500", detail: "We will tell you the date it is due." });
    expect(afterSteps({ ...none, balance_due: "2027-05-01" }, "2027-03-01")[0].text).toBe("Balance due by May 1, 2027");
  });
});

describe("closing: every way, from every stage", () => {
  const all = QUOTE_STATUSES as readonly QuoteStatus[];
  const before: QuoteStatus[] = ["request", "quoted", "renegotiating"];
  const accepted: QuoteStatus[] = ["accepted", "deposit_paid", "booked"];

  it("the team closes as Not now or Lost before acceptance, and may turn a Not now into Lost", () => {
    for (const s of [...before, "lost" as const]) {
      expect(staffCloseTransition(s, "not_now")).toEqual({ ok: true, status: "lost" });
      expect(staffCloseTransition(s, "lost")).toEqual({ ok: true, status: "lost" });
    }
  });

  it("an accepted request is never Not now or Lost: only 'The booking was cancelled'", () => {
    for (const s of accepted) {
      expect(staffCloseTransition(s, "not_now")).toEqual({ ok: false, error: 'This request was accepted. To close it, choose "The booking was cancelled".' });
      expect(staffCloseTransition(s, "lost").ok).toBe(false);
      expect(staffCloseTransition(s, "booking_cancelled")).toEqual({ ok: true, status: "cancelled" });
    }
  });

  it("a booking can be cancelled only where there is one", () => {
    for (const s of all.filter((x) => !accepted.includes(x))) expect(staffCloseTransition(s, "booking_cancelled").ok).toBe(false);
  });

  it("a completed or a cancelled request is not closed again", () => {
    for (const k of ["not_now", "lost", "booking_cancelled"] as const) {
      expect(staffCloseTransition("completed", k).ok).toBe(false);
      expect(staffCloseTransition("cancelled", k).ok).toBe(false);
    }
  });

  it("offers the team only the ways that are allowed", () => {
    expect(Object.fromEntries(all.map((s) => [s, staffCloseKinds(s)]))).toEqual({
      request: ["not_now", "lost"], quoted: ["not_now", "lost"], renegotiating: ["not_now", "lost"],
      accepted: ["booking_cancelled"], deposit_paid: ["booking_cancelled"], booked: ["booking_cancelled"],
      completed: [], lost: ["not_now", "lost"], cancelled: [],
    });
  });

  it("the advisor's three reasons are kept as three of the team's fixed keys", () => {
    expect(ADVISOR_CLOSE_REASONS).toEqual([
      { key: "client_cancelled", label: "My client is not travelling" },
      { key: "chose_other", label: "We booked elsewhere" },
      { key: "other", label: "Other" },
    ]);
    for (const r of ADVISOR_CLOSE_REASONS) expect(CLOSE_REASONS).toContain(r.key);
  });

  it("checks the team's form: a date for Not now, a reason for Lost, words for Other", () => {
    expect(issues(staffCloseSchema.safeParse({ kind: "not_now" }))).toContain("Choose the date to follow up");
    expect(staffCloseSchema.parse({ kind: "not_now", follow_up: "2027-04-01", reason: "" })).toMatchObject({ kind: "not_now", follow_up: "2027-04-01", reason: null, tell: false });
    expect(issues(staffCloseSchema.safeParse({ kind: "lost" }))).toContain("Choose a reason from the list");
    expect(issues(staffCloseSchema.safeParse({ kind: "lost", reason: "other" }))).toContain("Say in a few words why it was lost");
    expect(staffCloseSchema.safeParse({ kind: "lost", reason: "other", note: "Moved to 2029" }).success).toBe(true);
    expect(staffCloseSchema.safeParse({ kind: "lost", reason: "too far" }).success).toBe(false);
    expect(staffCloseSchema.safeParse({ kind: "booking_cancelled" }).success).toBe(true);
    expect(staffCloseSchema.safeParse({ kind: "advisor", reason: "price" }).success).toBe(false);
  });

  it("checks the advisor's form: one of their reasons, and words for Other", () => {
    expect(advisorCloseSchema.safeParse({ reason: "client_cancelled" }).success).toBe(true);
    expect(issues(advisorCloseSchema.safeParse({ reason: "price" }))).toContain("Choose a reason from the list");
    expect(issues(advisorCloseSchema.safeParse({ reason: "other" }))).toContain("Tell us in a few words why");
  });

  it("tells the advisor by default, except for Not now", () => {
    expect([tellAdvisorByDefault("not_now"), tellAdvisorByDefault("lost"), tellAdvisorByDefault("booking_cancelled")]).toEqual([false, true, true]);
  });
});

describe("reopening", () => {
  // Which stage it goes back to is the database's rule: supabase/tests/hub_quote_options_closing.test.sql.
  it("only a closed request can be reopened", () => {
    expect(QUOTE_STATUSES.filter(canReopen)).toEqual(["lost", "cancelled"]);
  });
});

describe("what a closed request says", () => {
  const closed = (over: Record<string, unknown>) => ({ status: "lost", close_kind: null, close_reason: null, close_note: null, follow_up_on: null, ...over }) as Parameters<typeof closeSummary>[0];

  it("for the team: how, why, and when to follow up", () => {
    expect(closeSummary(closed({ close_kind: "not_now", follow_up_on: "2027-03-03" }))).toBe("Not now · follow up on March 3, 2027");
    expect(closeSummary(closed({ close_kind: "lost", close_reason: "price" }))).toBe("Lost · Price");
    expect(closeSummary(closed({ status: "cancelled", close_kind: "advisor", close_reason: "chose_other" }))).toBe("Closed by the advisor · Chose another company");
    expect(closeSummary(closed({ status: "cancelled", close_kind: "booking_cancelled" }))).toBe("The booking was cancelled");
    // Closed before reasons existed, or from Zoho: nothing to add to the stage.
    expect(closeSummary(closed({}))).toBeNull();
    expect(closeSummary(closed({ status: "quoted", close_kind: "lost", close_reason: "price" }))).toBeNull();
  });

  it("is due for a follow-up from its date on, by Costa Rica's day", () => {
    const q = closed({ close_kind: "not_now", follow_up_on: "2027-03-03" });
    expect([followUpDue(q, "2027-03-02"), followUpDue(q, "2027-03-03"), followUpDue(q, "2027-03-09")]).toEqual([false, true, true]);
    expect(followUpDue(closed({ close_kind: "lost", follow_up_on: "2027-03-03" }), "2027-03-09")).toBe(false);
    expect(followUpDue(closed({ status: "request", close_kind: "not_now", follow_up_on: "2027-03-03" }), "2027-03-09")).toBe(false);
  });

  it("for the advisor: one calm line, and never the team's reason or note", () => {
    expect(advisorClosedLine({ status: "cancelled", close_kind: "advisor" })).toBe("You closed this request.");
    expect(advisorClosedLine({ status: "cancelled", close_kind: "booking_cancelled" })).toBe("This booking was cancelled.");
    expect(advisorClosedLine({ status: "cancelled", close_kind: null })).toBe("This request was cancelled.");
    expect(advisorClosedLine({ status: "lost", close_kind: "not_now" })).toBe("This request is closed for now.");
    expect(advisorClosedLine({ status: "lost", close_kind: "lost" })).toBe("This request is closed for now.");
  });
});

describe("Zoho: stages that already exist, and the rest as notes", () => {
  it("every way of closing lands on a stage the Booking already has", () => {
    // Not now and Lost are the Hub's "lost"; the advisor's close and a cancelled booking are "cancelled".
    expect(zohoStage("lost")).toBe("Closed Lost");
    expect(zohoStage("cancelled")).toBe("Cancelled");
    const targets = new Set<string>();
    for (const s of QUOTE_STATUSES) {
      for (const k of ["not_now", "lost", "booking_cancelled"] as const) {
        const t = staffCloseTransition(s, k);
        if (t.ok) targets.add(t.status);
      }
    }
    expect([...targets].sort()).toEqual(["cancelled", "lost"]);
  });

  it("the Booking amount is the latest version's total, or the accepted option's when the version has options", () => {
    expect(bookingAmount(9800, null)).toBe(9800);
    expect(bookingAmount(null, 3900.5)).toBe(3900.5);
    expect(bookingAmount(3950, 3900.5)).toBe(3950); // a revised single document sent after acceptance
    expect(bookingAmount(null, null)).toBeNull();
    expect(bookingAmount(undefined, undefined)).toBeNull();
  });
});

describe("Zoho: what the sync sends", () => {
  type Call = { url: string; method: string; body: Record<string, unknown> | null };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const ok = () => json({ data: [{ code: "SUCCESS", status: "success", details: { id: "1" } }] });
  function zoho(...answers: Response[]) {
    const calls: Call[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url: decodeURIComponent(String(url)), method: init?.method ?? "GET", body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
        const next = answers.shift();
        if (!next) throw new Error(`Unexpected request: ${init?.method ?? "GET"} ${url}`);
        return next;
      }),
    );
    return calls;
  }
  const quote = (over: Record<string, unknown>) => ({
    id: 1001, agent_id: "u1", title: "Family trip", status: "accepted", stage_push_pending: false, accepted_option_id: null,
    zoho_deal_id: "900001", zoho_deal_number: "Booking-0964", zoho_deal_name: "Booking-0964 Family trip", crm_tagged: true, crm_request_note_added: true, crm_attempts: 1, ...over,
  });
  function given(q: Record<string, unknown>, rows: Record<string, unknown> = {}) {
    db.rpc.mockImplementation(async (fn: string) => ({ data: fn === "claim_hub_quote_sync" ? [q] : null, error: null }));
    db.rows = { profiles: { id: "u1", email: "kate@sunlit.test", role: "agent", full_name: "Kate Moss" }, hub_quote_requests: { status: q.status, stage_push_pending: q.stage_push_pending }, hub_quote_proposals: null, hub_quote_messages: [], ...rows };
  }

  beforeEach(() => {
    resetZohoToken();
    db.rpc.mockReset();
    db.updates = [];
    vi.stubEnv("ZOHO_CLIENT_ID", "id");
    vi.stubEnv("ZOHO_CLIENT_SECRET", "secret");
    vi.stubEnv("ZOHO_REFRESH_TOKEN", "refresh");
    vi.stubEnv("ZOHO_API_URL", "https://api.zoho.test");
    vi.stubEnv("ZOHO_ACCOUNTS_URL", "https://accounts.zoho.test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://hub.test");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const token = () => json({ access_token: "tok", expires_in: 3600 });

  it("sends Accepted with the total of the option that was chosen", async () => {
    given(quote({ stage_push_pending: true, accepted_option_id: 72 }), { hub_quote_proposals: { total_price: null }, hub_quote_proposal_options: { total_price: 3900.5 } });
    const calls = zoho(token(), ok());
    await syncQuote(1001);
    expect(calls[1]).toMatchObject({ method: "PUT", url: "https://api.zoho.test/crm/v7/Deals/900001" });
    expect(calls[1].body).toEqual({ data: [{ Stage: "Accepted", Amount: 3900.5 }], trigger: ["workflow"] });
  });

  it("sends a request closed as Not now or Lost as Closed Lost, with no new field", async () => {
    given(quote({ status: "lost", stage_push_pending: true }));
    const calls = zoho(token(), ok());
    await syncQuote(1001);
    expect(calls[1].body).toEqual({ data: [{ Stage: "Closed Lost" }], trigger: ["workflow"] });
  });

  it("copies the option, the payments and the reason for closing to the Booking as notes, once", async () => {
    given(quote({}), {
      hub_quote_crm_notes: [
        { id: 5, title: "Quote accepted in the Hub", body: "The advisor accepted version 2. Option chosen: Caribbean, $3,900.50." },
        { id: 6, title: "Payment and booking details", body: "Deposit: $1,260 due by March 3, 2027" },
      ],
    });
    const calls = zoho(token(), ok(), ok());
    await syncQuote(1001);
    expect(calls[1]).toMatchObject({ method: "POST", url: "https://api.zoho.test/crm/v7/Deals/900001/Notes" });
    expect(calls[1].body).toEqual({ data: [{ Note_Title: "Quote accepted in the Hub", Note_Content: "The advisor accepted version 2. Option chosen: Caribbean, $3,900.50." }] });
    expect(calls[2].body).toEqual({ data: [{ Note_Title: "Payment and booking details", Note_Content: "Deposit: $1,260 due by March 3, 2027" }] });
    expect(db.updates.filter((u) => u.table === "hub_quote_crm_notes" && u.values.added === true)).toHaveLength(2);
  });

  it("keeps a note owed when Zoho refuses it, and says so", async () => {
    given(quote({}), { hub_quote_crm_notes: [{ id: 5, title: "Request closed in the Hub", body: "Closed in the Hub: lost. Reason: Price." }] });
    zoho(token(), json({ data: [{ code: "INVALID_DATA", status: "error", message: "invalid data", details: {} }] }, 400));
    await syncQuote(1001);
    expect(db.updates.some((u) => u.table === "hub_quote_crm_notes")).toBe(false);
    expect(db.updates.some((u) => u.table === "hub_quote_requests" && String(u.values.crm_sync_error ?? "").startsWith("Note not copied:"))).toBe(true);
  });
});

describe("emails", () => {
  const options = { appUrl: "https://hub.test", kind: "quote" as const };

  it("the advisor's receipt names the option and its total, and promises nothing about payment but an email", () => {
    // The payload hub_quote_accept() queues.
    const email = readPayload({ heading: "We received your acceptance", body: "You accepted: Caribbean, $3,900.50. Our team will email you the payment details.", href: "/quotes/12", cta: "Open your quote", quote: "Family trip", ref: "Booking-0964", details: [["You accepted", "Caribbean, $3,900.50"]] });
    const text = renderNotificationText(email, options);
    expect(text).toContain("Booking-0964 · Family trip\nWe received your acceptance");
    expect(text).toContain("You accepted: Caribbean, $3,900.50");
    expect(text).toContain("Open your quote: https://hub.test/quotes/12");
    expect(text).not.toMatch(/%|percent|bank|wire|card/i);
    expect(renderNotificationHtml(email, options)).toContain("Caribbean, $3,900.50");
  });

  it("the payment and booking email lists the steps as the page does", () => {
    // The payload hub_quote_set_after() queues: one [label, value] pair per fact.
    const email = readPayload({ heading: "Payment and booking details for this trip", body: "Our team added or changed the next steps for this trip.", href: "/quotes/12", cta: "Open your quote", quote: "Family trip", details: [["Deposit", "$1,260 due by March 3, 2027"], ["Balance", "$2,940 due by May 1, 2027"], ["Booking number", "TXM-88"]] });
    const text = renderNotificationText(email, options);
    expect(text).toContain("Deposit: $1,260 due by March 3, 2027\nBalance: $2,940 due by May 1, 2027\nBooking number: TXM-88");
    expect(renderNotificationHtml(email, options)).toContain("TXM-88");
  });
});

describe("dollar amounts", () => {
  it("the one formatter shows cents when there are any, so nobody reads a rounded total", () => {
    expect(usd(4999.5)).toBe("$4,999.50");
    expect(usd(6400)).toBe("$6,400");
  });
});

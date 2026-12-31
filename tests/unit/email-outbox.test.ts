import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A stand-in for the service client that keeps every call, and can refuse writes. */
const db = vi.hoisted(() => ({
  rpc: vi.fn(),
  writes: [] as { table: string; op: string; values: unknown; options?: unknown }[],
  failWrite: null as null | ((values: Record<string, unknown>) => boolean),
  /** The Booking number the request has by now. */
  number: null as string | null,
}));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    rpc: db.rpc,
    from: (table: string) => {
      let refused = false;
      const builder: Record<string, unknown> = new Proxy(
        {},
        {
          get(_t, prop: string) {
            if (prop === "then") return (resolve: (v: unknown) => void) => resolve({ data: table === "hub_quote_requests" ? { zoho_deal_number: db.number } : null, error: refused ? { message: "connection lost" } : null });
            return (...args: unknown[]) => {
              if (prop === "update" || prop === "insert" || prop === "upsert") {
                db.writes.push({ table, op: prop, values: args[0], options: args[1] });
                refused = Boolean(db.failWrite?.(args[0] as Record<string, unknown>));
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

const mail = vi.hoisted(() => ({ sendMail: vi.fn(), mailConfigured: vi.fn(() => true) }));
vi.mock("@/lib/mail", () => mail);

import { flushOutbox, queueStaffMailboxes, withBookingNumber } from "@/lib/hub/email-outbox";

const row = (over: Record<string, unknown> = {}) => ({ id: 7, user_id: null, to_email: "kate@sunlit.test", kind: "quote", subject: "Your quote is ready", payload: { heading: "Your quote is ready" }, attempts: 1, ...over });
const claimed = (...rows: Record<string, unknown>[]) =>
  db.rpc.mockImplementation(async (fn: string) => ({ data: fn === "claim_hub_email_outbox" ? rows : null, error: null }));
const marks = (status: string) => db.writes.filter((w) => w.table === "hub_email_outbox" && w.op === "update" && (w.values as { status?: string }).status === status);

beforeEach(() => {
  db.rpc.mockReset();
  db.writes = [];
  db.failWrite = null;
  db.number = null;
  mail.sendMail.mockReset();
  mail.sendMail.mockResolvedValue(undefined);
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://hub.test");
});
afterEach(() => vi.unstubAllEnvs());

describe("sending the queue (Q8)", () => {
  it("marks an email sent again when the first mark fails, and sends it only once", async () => {
    claimed(row());
    let failures = 2;
    db.failWrite = (values) => values.status === "sent" && failures-- > 0;
    const out = await flushOutbox({ kind: "quote" });

    expect(mail.sendMail).toHaveBeenCalledTimes(1);
    expect(marks("sent")).toHaveLength(3);
    expect(out).toMatchObject({ sent: 1, failed: 0 });
  });

  it("never puts a sent email back in the queue as a failure when it cannot be marked", async () => {
    claimed(row());
    db.failWrite = (values) => values.status === "sent";
    const out = await flushOutbox({ kind: "quote" });

    expect(mail.sendMail).toHaveBeenCalledTimes(1);
    // Not "pending" again with an error: that would send it a second time on the next run for sure.
    expect(marks("pending")).toHaveLength(0);
    expect(out).toMatchObject({ sent: 1, failed: 0 });
  });

  it("gives each email an id of its own, the same on every try, so a mail server can drop a repeat", async () => {
    claimed(row({ id: 41 }));
    await flushOutbox({ kind: "quote" });
    expect(mail.sendMail.mock.calls[0][0].messageId).toBe("<hub-outbox-41@hub.test>");
  });

  it("keeps a failed email for another try, and marks it failed on its fifth", async () => {
    mail.sendMail.mockRejectedValue(new Error("SMTP 451"));
    claimed(row({ id: 1, attempts: 2 }), row({ id: 2, attempts: 5 }));
    const out = await flushOutbox({ kind: "quote" });
    expect(marks("pending")).toHaveLength(1);
    expect(marks("failed")).toHaveLength(1);
    expect(out).toMatchObject({ sent: 0, failed: 2 });
  });

  it("waits longer after each failure, so an outage of the mailbox does not use up the tries", async () => {
    mail.sendMail.mockRejectedValue(new Error("SMTP 451"));
    claimed(...[1, 2, 3, 4].map((attempts) => row({ id: attempts, attempts })));
    const start = Date.now();
    await flushOutbox({ kind: "quote" });
    const minutes = marks("pending").map((w) => Math.floor((Date.parse((w.values as { not_before: string }).not_before) - start) / 60_000));
    expect(minutes).toEqual([10, 40, 160, 640]);
  });

  it("asks the database for the day's limit on announcements (HUB_DAILY_EMAIL_CAP, 300 unless set)", async () => {
    claimed();
    await flushOutbox({ kind: "announcement", limit: 40 });
    expect(db.rpc).toHaveBeenCalledWith("claim_hub_email_outbox", { p_limit: 40, p_kind: "announcement", p_daily_cap: 300 });
    vi.stubEnv("HUB_DAILY_EMAIL_CAP", "120");
    await flushOutbox({ kind: "announcement", limit: 40 });
    expect(db.rpc).toHaveBeenLastCalledWith("claim_hub_email_outbox", { p_limit: 40, p_kind: "announcement", p_daily_cap: 120 });
  });
});

describe("the email to the shared mailboxes (Q8, Q9)", () => {
  const quote = { id: 1001, title: "Family trip to Arenal", zoho_deal_number: null };

  it("is queued once for a new request, however many times the same form arrives", async () => {
    vi.stubEnv("QUOTE_STAFF_EMAILS", "desk@travelxm.test, sales@travelxm.test");
    await queueStaffMailboxes(quote, "New quote request", "Kate asked for a quote.", { once: "new-request", details: [["Travelers", "2 adults"]] });
    await queueStaffMailboxes(quote, "New quote request", "Kate asked for a quote.", { once: "new-request" });

    expect(db.writes).toHaveLength(2);
    for (const w of db.writes) {
      // "Insert unless it is already there": the database keeps one row per key.
      expect(w).toMatchObject({ table: "hub_email_outbox", op: "upsert", options: { onConflict: "dedupe_key", ignoreDuplicates: true } });
      expect((w.values as { dedupe_key: string }[]).map((r) => r.dedupe_key)).toEqual(["quote:1001:new-request:desk@travelxm.test", "quote:1001:new-request:sales@travelxm.test"]);
    }
    expect((db.writes[0].values as { payload: { details: unknown } }[])[0].payload.details).toEqual([["Travelers", "2 adults"]]);
  });

  it("is queued every time for things that do repeat, like a new message", async () => {
    vi.stubEnv("QUOTE_STAFF_EMAILS", "desk@travelxm.test");
    await queueStaffMailboxes(quote, "New message on a quote", "Can we add a hike?");
    expect(db.writes[0]).toMatchObject({ op: "insert" });
    expect((db.writes[0].values as { dedupe_key?: string }[])[0].dedupe_key).toBeUndefined();
  });
});

describe("an email about a request the team created (C4)", () => {
  const htmlOf = () => String(mail.sendMail.mock.calls[0][0].html);

  it("gets a link made for that email: the token goes out, only its hash is stored", async () => {
    db.rpc.mockImplementation(async (fn: string) => ({ data: fn === "claim_hub_email_outbox" ? [row({ user_id: "u1", payload: { heading: "Your quote is ready", body: "Open it here.", href: "/quotes/41", cta: "Open your quote", quote_access: 41 } })] : fn === "hub_quote_issue_access" ? 1 : null, error: null }));
    await flushOutbox({ kind: "quote" });

    const issue = db.rpc.mock.calls.find((c) => c[0] === "hub_quote_issue_access")!;
    expect(issue[1]).toMatchObject({ p_quote: 41, p_outbox: 7, p_days: 5 });
    const token = /https:\/\/hub\.test\/q\/([A-Za-z0-9_-]{43})/.exec(htmlOf())?.[1];
    expect(token).toBeTruthy();
    expect(issue[1].p_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(issue[1])).not.toContain(token!);
    expect(htmlOf()).not.toContain("/quotes/41");
    expect(htmlOf()).toContain("The button works for 5 days");
  });

  it("keeps the ordinary button when the request is not one the team created", async () => {
    db.rpc.mockImplementation(async (fn: string) => ({ data: fn === "claim_hub_email_outbox" ? [row({ user_id: "u1", payload: { heading: "Your quote is ready", href: "/quotes/41", cta: "Open your quote", quote_access: 41 } })] : null, error: null }));
    await flushOutbox({ kind: "quote" });
    expect(htmlOf()).toContain("https://hub.test/quotes/41");
    expect(htmlOf()).not.toContain("/q/");
  });

  it("does not send the email without its link when the link cannot be saved: it is tried again", async () => {
    db.rpc.mockImplementation(async (fn: string) => (fn === "hub_quote_issue_access" ? { data: null, error: { message: "db down" } } : { data: fn === "claim_hub_email_outbox" ? [row({ user_id: "u1", payload: { heading: "Your quote is ready", href: "/quotes/41", quote_access: 41 } })] : null, error: null }));
    const out = await flushOutbox({ kind: "quote" });
    expect(mail.sendMail).not.toHaveBeenCalled();
    expect(out).toMatchObject({ sent: 0 });
  });

  it("never makes a link for a team mailbox email (no account behind it)", async () => {
    claimed(row({ user_id: null, payload: { heading: "New quote request", href: "/admin/quotes/41", quote_access: 41 } }));
    await flushOutbox({ kind: "quote" });
    expect(db.rpc.mock.calls.some((c) => c[0] === "hub_quote_issue_access")).toBe(false);
  });
});

describe("what the team's mailbox is told (C10)", () => {
  it("carries the trip details under the message", async () => {
    vi.stubEnv("QUOTE_STAFF_EMAILS", "desk@travelxm.test");
    await queueStaffMailboxes({ id: 41, title: "Miller family", zoho_deal_number: null } as never, "New message on a quote", "Can we add a night?", { details: [["Travelers", "2 adults"], ["Dates", "Flexible"]] });
    const queued = db.writes.filter((w) => w.table === "hub_email_outbox");
    expect(queued).toHaveLength(1);
    expect((queued[0].values as { payload: { details: unknown } }[])[0].payload.details).toEqual([["Travelers", "2 adults"], ["Dates", "Flexible"]]);
  });
});

describe("the Booking number in an email about a request", () => {
  // Written before Zoho answered: the Hub's own count, one away from Zoho's.
  const early = (href: string, over: Record<string, unknown> = {}) =>
    row({ subject: "New quote request · Request #1007", payload: { heading: "New quote request", href, quote: "Family trip", ref: "Request #1007" }, created_at: new Date().toISOString(), ...over });
  const zohoOn = () => {
    for (const [k, v] of Object.entries({ ZOHO_CLIENT_ID: "a", ZOHO_CLIENT_SECRET: "b", ZOHO_REFRESH_TOKEN: "c", ZOHO_ACCOUNTS_URL: "http://localhost:1", ZOHO_API_URL: "http://localhost:1" })) vi.stubEnv(k, v);
  };
  const sent = () => mail.sendMail.mock.calls[0][0] as { subject: string; text: string; html: string };

  it("is Zoho's when the email leaves, in the subject and inside, for the team and for the advisor", async () => {
    db.number = "Booking-1006";
    claimed(early("/admin/quotes/1007"));
    await flushOutbox({ kind: "quote" });
    expect(sent().subject).toBe("New quote request · Booking-1006");
    for (const part of [sent().text, sent().html]) {
      expect(part).toContain("Booking-1006 · Family trip");
      expect(part).not.toContain("#1007");
    }
    mail.sendMail.mockClear();
    claimed(early("/quotes/1007"));
    await flushOutbox({ kind: "quote" });
    expect(sent().text).toContain("Booking-1006 · Family trip");
  });

  it("is waited for a few minutes; after that the team is told there is none yet", async () => {
    zohoOn();
    claimed(early("/admin/quotes/1007"));
    await flushOutbox({ kind: "quote" });
    expect(mail.sendMail).not.toHaveBeenCalled();
    expect(db.writes.at(-1)!.values).toMatchObject({ attempts: 0, claimed_at: null });
    claimed(early("/admin/quotes/1007", { created_at: new Date(Date.now() - 6 * 60_000).toISOString() }));
    await flushOutbox({ kind: "quote" });
    expect(sent().subject).toBe("New quote request · Hub request #1007, no Booking number yet");
  });

  it("never touches a trip's name that only looks like one", () => {
    expect(withBookingNumber("Request #1007 for the Millers", 1007, "Booking-1006")).toBe("Request #1007 for the Millers");
    expect(withBookingNumber("Quote accepted · Request #11007", 1007, "Booking-1006")).toBe("Quote accepted · Request #11007");
  });
});

describe("one thread per request", () => {
  const thread = { subject: "Booking-0971 · Johnson family", mark: "0f8fad5b-d9cb-469f-a165-70867728950e", reply_to: null as string | null };
  const about = (over: Record<string, unknown> = {}) => row({ payload: { heading: "Your quote is ready", href: "/quotes/12" }, created_at: new Date().toISOString(), attempts: 1, ...over });
  const answers = (rows: Record<string, unknown>[], found: (typeof thread)[]) =>
    db.rpc.mockImplementation(async (fn: string) => ({ data: fn === "claim_hub_email_outbox" ? rows : fn === "hub_quote_email_thread" ? found : null, error: null }));

  it("sends every email with the request's subject and hidden mark, and reservations as the reply address", async () => {
    vi.stubEnv("QUOTE_REPLY_TO", "reservations@travelxm.test");
    answers([about()], [thread]);
    await flushOutbox({ kind: "quote" });
    const sent = mail.sendMail.mock.calls[0][0];
    expect(sent).toMatchObject({ subject: thread.subject, replyTo: "reservations@travelxm.test", references: [`<hub-thread-${thread.mark}@hub.test>`] });
    expect(sent.text).toContain("reply to this email");
    expect(sent.text).not.toContain("not read");
  });
  it("continues the advisor's own email when the request was made from it", async () => {
    answers([about()], [{ ...thread, reply_to: "<first@agency.test>" }]);
    await flushOutbox({ kind: "quote" });
    expect(mail.sendMail.mock.calls[0][0].references[0]).toBe("<first@agency.test>");
  });
  it("leaves emails to the team out of the thread", async () => {
    vi.stubEnv("QUOTE_REPLY_TO", "reservations@travelxm.test");
    answers([about({ payload: { heading: "New quote request", href: "/admin/quotes/12" }, subject: "New quote request" })], [thread]);
    await flushOutbox({ kind: "quote" });
    expect(mail.sendMail.mock.calls[0][0].subject).toBe("New quote request");
    expect(mail.sendMail.mock.calls[0][0].replyTo).toBeUndefined();
  });
  it("waits a few minutes for the Booking number without using up a try, then goes without it", async () => {
    for (const [k, v] of Object.entries({ ZOHO_CLIENT_ID: "a", ZOHO_CLIENT_SECRET: "b", ZOHO_REFRESH_TOKEN: "c", ZOHO_ACCOUNTS_URL: "http://localhost:1", ZOHO_API_URL: "http://localhost:1" })) vi.stubEnv(k, v);
    answers([about()], []);
    await flushOutbox({ kind: "quote" });
    expect(mail.sendMail).not.toHaveBeenCalled();
    expect(db.writes.at(-1)!.values).toMatchObject({ attempts: 0, claimed_at: null });
    answers([about({ created_at: new Date(Date.now() - 6 * 60_000).toISOString() })], [thread]);
    await flushOutbox({ kind: "quote" });
    expect(db.rpc).toHaveBeenLastCalledWith("hub_quote_email_thread", { p_quote: 12, p_wait: false });
    expect(mail.sendMail).toHaveBeenCalledTimes(1);
  });
});

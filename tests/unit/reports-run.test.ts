import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ schedule: {} as Row, run: null as Row | null, writes: [] as Row[], failSent: 0, people: [] as Row[] }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: (table: string) => {
      let answer: unknown = { data: table === "hub_report_schedules" ? [db.schedule] : table === "hub_report_runs" ? db.run : [], error: null };
      const builder: Record<string, unknown> = new Proxy({}, {
        get(_t, prop: string) {
          if (prop === "then") return (resolve: (v: unknown) => void) => resolve(answer);
          return (values: Row, to?: number) => {
            // The database never answers more than 1,000 rows at once.
            if (table === "agent_summary" && prop === "eq" && (values as unknown) === "unconfirmed_signup") answer = { data: db.people.filter((p) => p.unconfirmed_signup === (to as unknown)), error: null };
            if (table === "agent_summary" && prop === "range") answer = { data: (answer as { data: Row[] }).data.slice(values as unknown as number, Math.min(to!, (values as unknown as number) + 999) + 1), error: null };
            if (prop === "insert") answer = db.run ? { data: null, error: { code: "23505" } } : { data: { id: "run-1" }, error: null };
            if (prop === "update") {
              db.writes.push(values);
              answer = values.status === "sent" && db.failSent-- > 0 ? { data: null, error: { message: "connection lost" } } : { data: [{ id: "run-1" }], error: null };
            }
            return builder;
          };
        },
      });
      return builder;
    },
  }),
}));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(), mailConfigured: () => true }));
vi.mock("@/lib/mail", () => mail);

import { loadReport, sendDueReports, type Schedule } from "@/lib/reports/run";
import { lastClose } from "@/lib/reports/schedule";

const close = lastClose({ frequency: "weekly", weekday: 1 }, new Date("2026-12-09T12:00:00Z"));
const after = (hours: number) => new Date(close.getTime() + hours * 3600_000);
const outcome = async (now = after(1)) => (await sendDueReports(now)).results[0].outcome;
const statuses = () => db.writes.map((w) => w.status).filter(Boolean);

beforeEach(() => {
  db.schedule = { id: "s1", name: "Weekly", enabled: true, frequency: "weekly", weekday: 1, created_at: "2026-01-01T00:00:00Z", active_since: null, category_id: null, everything_next: false, sections: [], recipients: ["boss@x.test"], note: null };
  db.run = null;
  db.writes = [];
  db.failSent = 0;
  mail.sendMail.mockReset();
  mail.sendMail.mockResolvedValue(undefined);
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://hub.test");
});
afterEach(() => vi.unstubAllEnvs());

describe("the scheduled reports", () => {
  it("sends a period that closed, once, under an id of its own", async () => {
    expect(await outcome()).toBe("sent");
    expect(mail.sendMail).toHaveBeenCalledTimes(1);
    expect(mail.sendMail.mock.calls[0][0]).toMatchObject({ to: ["boss@x.test"], messageId: "<hub-report-run-1@hub.test>", attachments: [{ filename: "travelxm-agents-dec-1-7-2026.xlsx" }] });
    db.run = { id: "run-1", status: "sent", attempts: 1, created_at: close.toISOString() };
    expect(await outcome()).toBe("already_sent");
    expect(mail.sendMail).toHaveBeenCalledTimes(1);
  });

  it("covers everything the first time, and only the period after that", async () => {
    db.schedule.everything_next = true;
    mail.sendMail.mockRejectedValueOnce(new Error("SMTP 451"));
    expect(await outcome()).toBe("failed");
    expect(db.writes).not.toContainEqual({ everything_next: false });
    db.run = { id: "run-1", status: "failed", attempts: 1, created_at: close.toISOString() };
    expect(await outcome()).toBe("sent");
    expect(mail.sendMail.mock.calls[1][0].subject).toBe("Weekly: Everything up to Dec 7, 2026");
    expect(db.writes.at(-1)).toEqual({ everything_next: false });
    db.schedule.everything_next = false;
    db.run = null;
    expect(await outcome()).toBe("sent");
    expect(mail.sendMail.mock.calls[2][0].subject).toBe("Weekly: Dec 1 – 7, 2026");
  });

  it("tries a failed one again, under the same id", async () => {
    db.run = { id: "run-1", status: "failed", attempts: 1, created_at: close.toISOString() };
    expect(await outcome()).toBe("sent");
    expect(db.writes[0]).toMatchObject({ status: "sending", attempts: 2 });
    expect(mail.sendMail.mock.calls[0][0].messageId).toBe("<hub-report-run-1@hub.test>");
  });

  it("leaves one that is being sent alone, and takes it over once it is stuck", async () => {
    db.run = { id: "run-1", status: "sending", attempts: 1, created_at: after(1).toISOString() };
    expect(await outcome(after(1.1))).toBe("in_progress");
    expect(await outcome(after(1.5))).toBe("sent");
  });

  it("gives up after three tries", async () => {
    db.run = { id: "run-1", status: "failed", attempts: 3, created_at: close.toISOString() };
    expect(await outcome()).toBe("gave_up");
    expect(mail.sendMail).not.toHaveBeenCalled();
  });

  it("does not send a period that closed more than three days ago", async () => {
    expect(await outcome(after(73))).toBe("not_due");
  });

  it("does not send a period that closed before the report was changed or switched back on", async () => {
    db.schedule.active_since = after(0.5).toISOString();
    expect(await outcome()).toBe("not_due");
    expect(mail.sendMail).not.toHaveBeenCalled();
    // The next one goes out as always.
    expect(await outcome(after(7 * 24 + 1))).toBe("sent");
  });

  it("counts every new agent past the first 1,000, and no sign-up that never confirmed its email", async () => {
    db.people = Array.from({ length: 2300 }, (_, i) => ({ id: `p${i}`, full_name: null, email: `p${i}@x.test`, company: null, country: null, created_at: after(-1).toISOString(), unconfirmed_signup: i % 10 === 0 }));
    const report = await loadReport({ ...db.schedule, sections: ["new_agents"] } as Schedule, { start: after(-24), end: after(0) });
    expect(report.totals.newAgents).toBe(2070);
  });

  it("marks a sent report again when the first mark fails, and never as failed: it would be emailed twice", async () => {
    db.failSent = 2;
    expect(await outcome()).toBe("sent");
    expect(statuses()).toEqual(["sent", "sent", "sent"]);
    db.writes = [];
    db.failSent = 99;
    expect(await outcome()).toBe("sent");
    expect(statuses()).toEqual(["sent", "sent", "sent"]);
  });

  it("records why the mailbox refused it", async () => {
    mail.sendMail.mockRejectedValue(new Error("SMTP 451"));
    expect(await outcome()).toBe("failed");
    expect(db.writes.at(-1)).toMatchObject({ status: "failed", error: "SMTP 451" });
  });
});

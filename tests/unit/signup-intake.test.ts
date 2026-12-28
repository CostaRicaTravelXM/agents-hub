import { beforeEach, describe, expect, it, vi } from "vitest";

/** A stand-in for the service-role database: the advisor's intake row, and what was queued in the outbox. */
const db = vi.hoisted(() => ({
  intake: null as Record<string, unknown> | null,
  outbox: [] as { dedupe_key: string; to_email: string; subject: string; payload: Record<string, unknown> }[],
  marked: 0,
  mailboxes: ["quotes@travelxm.test"] as string[],
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({}),
  createServiceClient: () => ({
    from: (table: string) =>
      table === "hub_email_outbox"
        ? {
            // The outbox's unique dedupe_key: a row already there is left alone.
            upsert: async (rows: typeof db.outbox) => {
              for (const r of rows) if (!db.outbox.some((o) => o.dedupe_key === r.dedupe_key)) db.outbox.push(r);
              return { error: null };
            },
          }
        : {
            select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: db.intake, error: null }) }) }),
            update: (values: Record<string, unknown>) => ({
              eq: () => ({
                is: async () => {
                  if (db.intake && !db.intake.client_alert_at) {
                    Object.assign(db.intake, values);
                    db.marked++;
                  }
                  return { error: null };
                },
              }),
            }),
          },
  }),
}));
vi.mock("@/lib/env", () => ({ env: { get quoteStaffEmails() { return db.mailboxes; } } }));

import { closeHostMatch, editDistance, hostSuggestions, normalizeAgencyName } from "@/lib/hub/host-match";
import * as intake from "@/lib/hub/intake";
import { alertClientNow } from "@/lib/hub/intake-server";
import { answersNote } from "@/lib/hub/profile-requirements";
import { ZOHO_INTAKE_FIELDS, buildZohoLead, PLACEHOLDER_COMPANY } from "@/lib/zoho/fields";
import type { Viewer } from "@/lib/auth";

const VERIFIED = ["Cruise Brothers", "Nexion", "Outside Agents", "Travel Planners International (TPI)", "Fora Travel", "KHM Travel Group", "Avoya Travel", "TPI", "Gifted Travel Network", "Smith & Sons Travel, Inc."];

describe("Did you mean: a host agency name close to a verified one", () => {
  it("offers the verified name for other capitals", () => {
    expect(closeHostMatch("cruise brothers", VERIFIED)).toBe("Cruise Brothers");
    expect(closeHostMatch("CRUISE BROTHERS", VERIFIED)).toBe("Cruise Brothers");
  });

  it("offers it for extra, missing or doubled spaces", () => {
    expect(closeHostMatch("Cruise  Brothers", VERIFIED)).toBe("Cruise Brothers");
    expect(closeHostMatch("CruiseBrothers", VERIFIED)).toBe("Cruise Brothers");
    expect(closeHostMatch("Outside  agents", VERIFIED)).toBe("Outside Agents");
  });

  it("offers it for other punctuation, & for and, and a missing Inc", () => {
    expect(closeHostMatch("Cruise-Brothers.", VERIFIED)).toBe("Cruise Brothers");
    expect(closeHostMatch("smith and sons travel", VERIFIED)).toBe("Smith & Sons Travel, Inc.");
    expect(closeHostMatch("Smith & Sons Travel", VERIFIED)).toBe("Smith & Sons Travel, Inc.");
    expect(closeHostMatch("Nexion LLC", VERIFIED)).toBe("Nexion");
  });

  it("offers it for a short form advisors write", () => {
    expect(closeHostMatch("Cruise Bros", VERIFIED)).toBe("Cruise Brothers");
    expect(closeHostMatch("cruise bros.", VERIFIED)).toBe("Cruise Brothers");
    expect(closeHostMatch("Travel Planners Intl (TPI)", VERIFIED)).toBe("Travel Planners International (TPI)");
  });

  it("offers it for a small typing slip", () => {
    expect(closeHostMatch("Cruise Brohters", VERIFIED)).toBe("Cruise Brothers");
    expect(closeHostMatch("Cruise Brother", VERIFIED)).toBe("Cruise Brothers");
    expect(closeHostMatch("Nexon", VERIFIED)).toBe("Nexion");
    expect(closeHostMatch("Outsde Agents", VERIFIED)).toBe("Outside Agents");
    expect(closeHostMatch("Gifted Travl Netwrk", VERIFIED)).toBe("Gifted Travel Network");
  });

  it("offers nothing when the name is typed exactly as verified", () => {
    expect(closeHostMatch("Cruise Brothers", VERIFIED)).toBeNull();
    expect(closeHostMatch("  Cruise Brothers  ", VERIFIED)).toBeNull();
    expect(closeHostMatch("TPI", VERIFIED)).toBeNull();
  });

  it("offers nothing for a clearly different name", () => {
    expect(closeHostMatch("Sunset Travel Partners", VERIFIED)).toBeNull();
    expect(closeHostMatch("Cruise Planners", VERIFIED)).toBeNull();
    expect(closeHostMatch("Brothers Cruises of Miami", VERIFIED)).toBeNull();
    expect(closeHostMatch("Aroya Travel Club", VERIFIED)).toBeNull();
    // One letter apart, but a different first letter: far more often another agency than a typo.
    expect(closeHostMatch("Dexion", VERIFIED)).toBeNull();
  });

  it("matches a very short name only when it is the same name", () => {
    expect(closeHostMatch("tpi", VERIFIED)).toBe("TPI");
    expect(closeHostMatch("T.P.I.", VERIFIED)).toBe("TPI");
    expect(closeHostMatch("TPA", VERIFIED)).toBeNull();
    expect(closeHostMatch("KHM", VERIFIED)).toBeNull();
    expect(closeHostMatch("Fora", VERIFIED)).toBeNull();
    expect(closeHostMatch("a", VERIFIED)).toBeNull();
    expect(closeHostMatch("", VERIFIED)).toBeNull();
    expect(closeHostMatch("   ", VERIFIED)).toBeNull();
    expect(closeHostMatch("&", VERIFIED)).toBeNull();
  });

  it("picks the closest of two candidates, and works with an empty list", () => {
    expect(closeHostMatch("Travel Edgee", ["Travel Edge", "Travel Ledge"])).toBe("Travel Edge");
    expect(closeHostMatch("Cruise Bros", [])).toBeNull();
  });

  it("normalises names and counts edits the way the rule needs", () => {
    expect(normalizeAgencyName("  Smith & Sons Travel, Inc. ")).toBe("smith and sons travel");
    expect(normalizeAgencyName("Café Voyages")).toBe("cafe voyages");
    expect(normalizeAgencyName("Inc")).toBe("inc");
    expect(editDistance("brothers", "brohters")).toBe(1);
    expect(editDistance("nexion", "nexon")).toBe(1);
    expect(editDistance("abc", "")).toBe(3);
  });

  it("suggests while typing from two letters on, with a limit", () => {
    expect(hostSuggestions("c", VERIFIED, 30)).toEqual([]);
    expect(hostSuggestions("tr", VERIFIED, 30)).toContain("Fora Travel");
    expect(hostSuggestions("travel", VERIFIED, 2)).toHaveLength(2);
    expect(hostSuggestions("CRUISE", VERIFIED, 30)).toEqual(["Cruise Brothers"]);
  });
});

describe("who is stopped for the two questions after signing up", () => {
  const fresh = { first_run: true, questions_answered_at: null, questions_dismissed_at: null };

  it("a new advisor, by password or email link, is asked", () => {
    expect(intake.needsFirstQuestions("agent", fresh)).toBe(true);
  });

  it("a new advisor who came in with Google is asked: the database marks the account the same way, with no host agency answer yet", () => {
    expect(intake.needsFirstQuestions("agent", { ...fresh })).toBe(true);
    expect(intake.hostDraftFromIntake({ books_through_host: null, host_agency: null })).toEqual({});
  });

  it("an account that existed before has no row and is never asked", () => {
    expect(intake.needsFirstQuestions("agent", null)).toBe(false);
    expect(intake.needsFirstQuestions("agent", undefined)).toBe(false);
  });

  it("an account the team created or invited is not asked", () => {
    expect(intake.needsFirstQuestions("agent", { first_run: false, questions_answered_at: null })).toBe(false);
  });

  it("TravelXM staff are never asked, whatever their row says", () => {
    expect(intake.needsFirstQuestions("admin", fresh)).toBe(false);
    expect(intake.needsFirstQuestions("content_manager", fresh)).toBe(false);
    expect(intake.needsFirstQuestions(null, fresh)).toBe(false);
  });

  it("once answered, never again", () => {
    expect(intake.needsFirstQuestions("agent", { first_run: true, questions_answered_at: "2026-12-24T10:00:00Z" })).toBe(false);
  });

  it("the Profile card is for the accounts that were never stopped, until answered or closed", () => {
    expect(intake.offersQuestionsCard("agent", null)).toBe(true);
    expect(intake.offersQuestionsCard("agent", { first_run: false, questions_answered_at: null, questions_dismissed_at: null })).toBe(true);
    expect(intake.offersQuestionsCard("agent", { first_run: false, questions_answered_at: "2026-12-24", questions_dismissed_at: null })).toBe(false);
    expect(intake.offersQuestionsCard("agent", { first_run: false, questions_answered_at: null, questions_dismissed_at: "2026-12-24" })).toBe(false);
    // A new advisor meets the questions on /welcome instead.
    expect(intake.offersQuestionsCard("agent", fresh)).toBe(false);
    expect(intake.offersQuestionsCard("admin", null)).toBe(false);
  });
});

describe("the host agency answer", () => {
  it("accepts only the three answers", () => {
    expect(intake.isHostAnswer("yes")).toBe(true);
    expect(intake.isHostAnswer("not_sure")).toBe(true);
    expect(intake.isHostAnswer("maybe")).toBe(false);
    expect(intake.isHostAnswer(undefined)).toBe(false);
    expect(intake.HOST_OPTIONS.map((o) => o.label)).toEqual(["Yes", "No", "Not sure"]);
  });

  it("keeps the agency's name only with yes, tidied", () => {
    expect(intake.cleanHostAgency("yes", "  Cruise   Brothers ")).toBe("Cruise Brothers");
    expect(intake.cleanHostAgency("yes", "   ")).toBeNull();
    expect(intake.cleanHostAgency("no", "Cruise Brothers")).toBeNull();
    expect(intake.cleanHostAgency("not_sure", "Cruise Brothers")).toBeNull();
    expect(intake.cleanHostAgency("yes", "x".repeat(300))).toHaveLength(200);
  });

  it("starts the profile form with it, so it is not asked twice", () => {
    expect(intake.hostDraftFromIntake({ books_through_host: "yes", host_agency: "Cruise Brothers" })).toEqual({ host_affiliated: "yes", host_agency: "Cruise Brothers" });
    expect(intake.hostDraftFromIntake({ books_through_host: "yes", host_agency: null })).toEqual({ host_affiliated: "yes" });
    expect(intake.hostDraftFromIntake({ books_through_host: "no", host_agency: null })).toEqual({ host_affiliated: "no" });
    // Not sure: nothing is prefilled, so the form asks again.
    expect(intake.hostDraftFromIntake({ books_through_host: "not_sure", host_agency: null })).toEqual({});
    expect(intake.hostDraftFromIntake(null)).toEqual({});
  });

  it("the explanation of No covers someone who owns or works for an agency", () => {
    expect(intake.HOST_OPTIONS.find((o) => o.value === "no")!.explain).toMatch(/own or work for an agency/);
  });
});

describe("Zoho: nothing new is written", () => {
  it("has no field name for any of the three answers yet", () => {
    expect(Object.values(ZOHO_INTAKE_FIELDS).every((v) => v === null)).toBe(true);
  });

  it("the sign-up Lead is what it was: the placeholder company for a blank business name, never the host agency", () => {
    const lead = buildZohoLead({ firstName: "Kate", lastName: "Moss", email: "kate@sunlit.test", agency: "", phone: "", independent: false, leadSource: "Agents Hub" });
    expect(lead.Company).toBe(PLACEHOLDER_COMPANY);
    expect(Object.keys(lead).sort()).toEqual(["Company", "Email", "First_Name", "Last_Name", "Lead_Source"]);
  });

  it("the two answers are plain lines at the end of the profile note the Hub already writes", () => {
    const lines = intake.intakeNoteLines({ sold_costa_rica: "few", has_client_now: true, questions_answered_at: "2026-12-24" });
    expect(lines).toEqual(["Sold Costa Rica before: A few trips", "Client interested in Costa Rica when asked in the Hub: Yes"]);
    const note = answersNote({ company: "Sunlit Travel" }, new Date("2026-12-24T00:00:00Z"), lines);
    expect(note.split("\n").slice(-3)).toEqual(["Company name: Sunlit Travel", ...lines]);
    expect(intake.intakeNoteLines({ sold_costa_rica: null, has_client_now: null, questions_answered_at: null })).toEqual([]);
    expect(intake.intakeNoteLines(null)).toEqual([]);
    // Without them the note is unchanged.
    expect(answersNote({ company: "Sunlit Travel" }, new Date("2026-12-24T00:00:00Z"))).not.toMatch(/Sold Costa Rica/);
  });
});

describe("the alert to the quotes desk: a new advisor has a client now", () => {
  const advisor = { id: "u1", name: "Kate Moss", business: "Sunlit Travel", email: "kate@sunlit.test", hostAgency: "Cruise Brothers", sold: "few" };
  const viewer = { id: "u1", email: "kate@sunlit.test", profile: { role: "agent", first_name: "Kate", last_name: "Moss", full_name: "Kate Moss", company: "Sunlit Travel", is_independent: false } } as unknown as Viewer;

  beforeEach(() => {
    db.intake = { first_run: true, has_client_now: true, client_alert_at: null, host_agency: "Cruise Brothers", sold_costa_rica: "few" };
    db.outbox = [];
    db.marked = 0;
    db.mailboxes = ["quotes@travelxm.test"];
  });

  it("says who, their business and their email, and links to the advisor in Admin", () => {
    const [row, ...rest] = intake.buildClientAlert(advisor, ["quotes@travelxm.test"]);
    expect(rest).toHaveLength(0);
    expect(row.to_email).toBe("quotes@travelxm.test");
    expect(row.kind).toBe("quote");
    expect(row.subject).toBe("A new advisor has a client now: Kate Moss");
    expect(row.payload.body).toContain("A new advisor has a client now: Kate Moss, Sunlit Travel, kate@sunlit.test.");
    expect(row.payload.href).toBe("/admin/agents/u1");
    expect(row.payload.details).toEqual([
      ["Advisor", "Kate Moss"],
      ["Business", "Sunlit Travel"],
      ["Email", "kate@sunlit.test"],
      ["Host agency", "Cruise Brothers"],
      ["Sold Costa Rica before", "A few trips"],
    ]);
  });

  it("copes with no business name and no name", () => {
    const [row] = intake.buildClientAlert({ id: "u2", name: " ", business: null, email: "x@y.test" }, ["quotes@travelxm.test"]);
    expect(row.subject).toBe("A new advisor has a client now: x@y.test");
    expect(row.payload.body).toContain("x@y.test, no business name yet, x@y.test.");
    expect(row.payload.details).toHaveLength(3);
  });

  it("is worded differently for an older account answering on its Profile page", () => {
    const [row] = intake.buildClientAlert({ ...advisor, isNew: false }, ["quotes@travelxm.test"]);
    expect(row.subject).toBe("An advisor has a client now: Kate Moss");
    expect(row.payload.body).toContain("They said so on their Profile page.");
  });

  it("has one key per advisor and mailbox, whatever the capitals", () => {
    expect(intake.clientAlertKey("u1", " Quotes@TravelXM.test ")).toBe("advisor-client-now:u1:quotes@travelxm.test");
    const rows = intake.buildClientAlert(advisor, ["a@x.test", "b@x.test"]);
    expect(new Set(rows.map((r) => r.dedupe_key)).size).toBe(2);
  });

  it("is queued once, however often it is asked for", async () => {
    expect(await alertClientNow(viewer)).toBe("queued");
    expect(db.outbox).toHaveLength(1);
    expect(db.marked).toBe(1);
    expect(await alertClientNow(viewer)).toBe("already");
    expect(await alertClientNow(viewer)).toBe("already");
    expect(db.outbox).toHaveLength(1);
  });

  it("is not doubled when the mark on the advisor was lost: the outbox key stops it", async () => {
    await alertClientNow(viewer);
    db.intake!.client_alert_at = null;
    expect(await alertClientNow(viewer)).toBe("queued");
    expect(db.outbox).toHaveLength(1);
  });

  it("is not sent for an advisor without a client, and waits when no mailbox is set", async () => {
    db.intake!.has_client_now = false;
    expect(await alertClientNow(viewer)).toBe("failed");
    db.intake!.has_client_now = true;
    db.mailboxes = [];
    expect(await alertClientNow(viewer)).toBe("no-mailbox");
    expect(db.outbox).toHaveLength(0);
    // Still owed: sent on a later visit, once a mailbox is set.
    expect(db.intake!.client_alert_at).toBeNull();
  });
});

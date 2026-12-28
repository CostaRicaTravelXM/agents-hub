/**
 * What an advisor tells the Hub at sign-up and right after their first sign-in.
 * Pure, so the forms, the server actions, Admin and the tests read one definition.
 * Stored in public.hub_advisor_intake (migration 20261224000010).
 */

/* ------------------------------------------------------------------ the host agency question (sign-up) */

export const HOST_ANSWERS = ["yes", "no", "not_sure"] as const;
export type HostAnswer = (typeof HOST_ANSWERS)[number];

export const HOST_QUESTION = "Do you book through a host agency?";

/** Each answer with its one-line explanation, in the order shown. */
export const HOST_OPTIONS: { value: HostAnswer; label: string; explain: string }[] = [
  { value: "yes", label: "Yes", explain: "I book under a larger agency\u2019s credentials and it pays my commission." },
  { value: "no", label: "No", explain: "I book with my own credentials, or I own or work for an agency that has them." },
  { value: "not_sure", label: "Not sure", explain: "That is fine. We will ask again later." },
];

export const HOST_ANSWER_LABEL: Record<HostAnswer, string> = { yes: "Yes", no: "No", not_sure: "Not sure" };

export function isHostAnswer(v: unknown): v is HostAnswer {
  return typeof v === "string" && (HOST_ANSWERS as readonly string[]).includes(v);
}

/** The host agency name as stored: trimmed, single spaces, 200 characters at most. Only kept with "yes". */
export function cleanHostAgency(answer: HostAnswer | null | undefined, name: string | null | undefined): string | null {
  if (answer !== "yes") return null;
  const v = (name ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  return v || null;
}

/* ------------------------------------------------------------------ the two questions after sign-up */

export const SOLD_ANSWERS = ["never", "few", "regularly"] as const;
export type SoldAnswer = (typeof SOLD_ANSWERS)[number];

export const SOLD_QUESTION = "Have you sold Costa Rica before?";
export const SOLD_OPTIONS: { value: SoldAnswer; label: string }[] = [
  { value: "never", label: "Never" },
  { value: "few", label: "A few trips" },
  { value: "regularly", label: "Regularly" },
];
export const SOLD_LABEL: Record<SoldAnswer, string> = { never: "Never", few: "A few trips", regularly: "Regularly" };

export const CLIENT_QUESTION = "Do you have a client interested in Costa Rica right now?";
export const CLIENT_OPTIONS: { value: "yes" | "no"; label: string }[] = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "Not yet" },
];

export function isSoldAnswer(v: unknown): v is SoldAnswer {
  return typeof v === "string" && (SOLD_ANSWERS as readonly string[]).includes(v);
}

/** The row of public.hub_advisor_intake, as the app reads it. */
export type Intake = {
  first_run: boolean;
  books_through_host: string | null;
  host_agency: string | null;
  sold_costa_rica: string | null;
  has_client_now: boolean | null;
  questions_answered_at: string | null;
  questions_dismissed_at: string | null;
  client_alert_at: string | null;
};

/**
 * Should this account be stopped for the two questions?
 *
 * Only an advisor whose account was created through the Hub's own sign-up after
 * this feature (the database marks those `first_run`: password, email link and
 * Google), and only until both are answered. Never: an account that existed
 * before (it has no row), one the team created or invited (`first_run` false),
 * or anyone on the TravelXM team.
 */
export function needsFirstQuestions(role: string | null | undefined, intake: Pick<Intake, "first_run" | "questions_answered_at"> | null | undefined): boolean {
  if (role !== "agent") return false;
  if (!intake?.first_run) return false;
  return !intake.questions_answered_at;
}

/**
 * Should the Profile page offer the same two questions as an optional card?
 * For advisors who were never stopped for them, until answered or closed.
 */
export function offersQuestionsCard(role: string | null | undefined, intake: Pick<Intake, "first_run" | "questions_answered_at" | "questions_dismissed_at"> | null | undefined): boolean {
  if (role !== "agent") return false;
  if (intake?.questions_answered_at || intake?.questions_dismissed_at) return false;
  return !intake?.first_run;
}

/**
 * What the profile form starts with, from the sign-up answer, so nobody is asked
 * twice: "yes" and the agency typed, or "no". "Not sure" prefills nothing: the
 * form asks again.
 */
export function hostDraftFromIntake(intake: Pick<Intake, "books_through_host" | "host_agency"> | null | undefined): { host_affiliated?: string; host_agency?: string } {
  if (intake?.books_through_host === "yes") return { host_affiliated: "yes", ...(intake.host_agency ? { host_agency: intake.host_agency } : {}) };
  if (intake?.books_through_host === "no") return { host_affiliated: "no" };
  return {};
}

/** Extra lines for the "Agents Hub profile" note the Hub already leaves on the Zoho record. */
export function intakeNoteLines(intake: Pick<Intake, "sold_costa_rica" | "has_client_now" | "questions_answered_at"> | null | undefined): string[] {
  if (!intake?.questions_answered_at) return [];
  const lines: string[] = [];
  if (isSoldAnswer(intake.sold_costa_rica)) lines.push(`Sold Costa Rica before: ${SOLD_LABEL[intake.sold_costa_rica]}`);
  if (intake.has_client_now !== null) lines.push(`Client interested in Costa Rica when asked in the Hub: ${intake.has_client_now ? "Yes" : "Not yet"}`);
  return lines;
}

/* ------------------------------------------------------------------ the alert to the quotes desk */

export type ClientAlertAdvisor = {
  id: string;
  name: string;
  business: string | null;
  email: string;
  hostAgency?: string | null;
  sold?: string | null;
  /** False for an account older than the questions, answering them on its Profile page. */
  isNew?: boolean;
};

export type OutboxRow = { to_email: string; kind: "quote"; subject: string; payload: { heading: string; body: string; href: string; cta: string; details: [string, string][] }; dedupe_key: string };

/** One alert per advisor and mailbox, ever: the key the outbox refuses to hold twice. */
export function clientAlertKey(userId: string, mailbox: string): string {
  return `advisor-client-now:${userId}:${mailbox.trim().toLowerCase()}`;
}

/**
 * "A new advisor has a client now", one row per shared mailbox (QUOTE_STAFF_EMAILS).
 * Queued as a quote email, so it leaves at once and is never held by the daily cap.
 */
export function buildClientAlert(advisor: ClientAlertAdvisor, mailboxes: readonly string[]): OutboxRow[] {
  const name = advisor.name.trim() || advisor.email;
  const business = advisor.business?.trim() || "no business name yet";
  const details: [string, string][] = [
    ["Advisor", name],
    ["Business", business],
    ["Email", advisor.email],
  ];
  if (advisor.hostAgency) details.push(["Host agency", advisor.hostAgency]);
  if (isSoldAnswer(advisor.sold)) details.push(["Sold Costa Rica before", SOLD_LABEL[advisor.sold]]);
  const who = advisor.isNew === false ? "An advisor" : "A new advisor";
  const when = advisor.isNew === false ? "They said so on their Profile page." : "They said so right after signing up.";
  return mailboxes.map((mailbox) => ({
    to_email: mailbox,
    kind: "quote" as const,
    subject: `${who} has a client now: ${name}`.slice(0, 200),
    payload: {
      heading: `${who} has a client now`,
      body: `${who} has a client now: ${name}, ${business}, ${advisor.email}. ${when} They may not have sent a request yet, so a short hello today is worth it.`,
      href: `/admin/agents/${advisor.id}`,
      cta: "Open the advisor in Admin",
      details,
    },
    dedupe_key: clientAlertKey(advisor.id, mailbox),
  }));
}

/**
 * Where a request stands, for the team: the eight steps with their dates, and
 * who is being waited for and for how long. Pure, so the request page and any
 * list or board of requests show the same.
 */
import { hasAfterStage } from "@/lib/hub/quote-after";
import { QUOTE_STAGES, QUOTE_STATUSES, isOpen, type QuoteStatus, type TeamStage } from "@/lib/hub/quote-stages";

export const TIMELINE = [
  { status: "request", label: "Request" },
  { status: "quoting", label: "Quoting" },
  { status: "quoted", label: "Quoted" },
  { status: "renegotiating", label: "Changes" },
  { status: "accepted", label: "Accepted" },
  { status: "deposit_paid", label: "Deposit" },
  { status: "booked", label: "Booked" },
  { status: "completed", label: "Completed" },
] as const satisfies readonly { status: TeamStage; label: string }[];
export type TimelineStatus = (typeof TIMELINE)[number]["status"];

/** `skipped`: a step the request went past without it ever happening (nobody asked for changes, or the quote went out without “Quoting”). */
export type TimelineStep = { status: TimelineStatus; label: string; state: "done" | "current" | "next" | "later" | "skipped"; date: string | null };

/** The team is working on the quote: since when, what for, and who said so. */
export type Quoting = { since: string; note: string | null; by: string | null };

const at = (s: TeamStage | null | undefined) => TIMELINE.findIndex((t) => t.status === s);
const NEXT: Partial<Record<TeamStage, TimelineStatus>> = { request: "quoting", quoting: "quoted", quoted: "accepted", renegotiating: "quoted", accepted: "deposit_paid", deposit_paid: "booked", booked: "completed" };
const BY_LABEL = new Map(QUOTE_STATUSES.map((s) => [QUOTE_STAGES[s].label, s]));

/** The stage a line of the history says the request moved to, or null when it says something else. */
function stageIn(body: string, now: QuoteStatus): QuoteStatus | null {
  if (/^TravelXM sent (the|an updated) quote/.test(body)) return at(now) < at("accepted") ? "quoted" : null; // A version sent after acceptance moves nothing.
  if (body.startsWith("Changes requested")) return "renegotiating";
  if (body.startsWith("Quote accepted")) return "accepted";
  const moved = /^TravelXM moved this to (.+)\.$/.exec(body);
  return moved ? (BY_LABEL.get(moved[1]) ?? null) : null;
}

/**
 * The eight steps. The dates come from the history of the request (its 'event'
 * lines, oldest first): moving a request back forgets the steps after it, so a
 * step is only ticked when it is really behind. `status` is the stage to show,
 * which may be one that has not been sent to the advisor yet. `quotingSince`:
 * the day the team started quoting; while the request has no quote, that is
 * where it stands.
 */
export function quoteTimeline(q: { status: QuoteStatus; quotingSince?: string | null; closedFrom?: QuoteStatus | null; createdAt: string; statusChangedAt: string | null; events: { body: string; created_at: string }[] }): TimelineStep[] {
  const dates: Partial<Record<TeamStage, string>> = { request: q.createdAt };
  let now: QuoteStatus = "request";
  for (const e of q.events) {
    const next = stageIn(e.body, now);
    if (!next || at(next) < 0) continue;
    // A new version answers the changes that were asked for: that step did happen, and stays.
    for (const t of TIMELINE.slice(at(next) + 1)) if (!(next === "quoted" && t.status === "renegotiating")) delete dates[t.status];
    if (next !== "request") dates[next] = e.created_at;
    now = next;
  }
  if (q.quotingSince) dates.quoting = q.quotingSince;
  const team = (s: QuoteStatus): TeamStage => (s === "request" && q.quotingSince ? "quoting" : s);
  const closed = at(q.status) < 0;
  const here = closed ? Math.max(0, at(team(q.closedFrom ?? now))) : at(team(q.status));
  if (!closed && now !== q.status && q.statusChangedAt && q.status !== "request") dates[q.status] = q.statusChangedAt;
  return TIMELINE.map((t, i) => {
    const date = i <= here ? (dates[t.status] ?? null) : null;
    const behind = i < here || (closed && i === here) || q.status === "completed";
    const state = behind ? ((t.status === "renegotiating" || t.status === "quoting") && !date ? "skipped" : "done") : i === here ? "current" : !closed && NEXT[team(q.status)] === t.status ? "next" : "later";
    return { status: t.status, label: t.label, state, date };
  });
}

/**
 * What moving a request to a stage asks for first: the quote itself, the
 * deposit, the booking number, or a yes to clearing the acceptance. Null: only
 * the stage changes. The stage line and the board follow this one rule.
 */
export function stageNeeds(from: TeamStage, to: TeamStage, hasProposal: boolean): "quote" | "deposit" | "booking" | "acceptance" | null {
  if (from === "quoting" || to === "quoting") return to === "quoted" ? "quote" : null; // Going into Quoting asks for its note (QuotingDialog).
  // "Quoted" is reached by sending the quote; moving there by hand is only for going back to one already sent.
  if (to === "quoted" && (!hasProposal || from === "renegotiating")) return "quote";
  if (to === "deposit_paid" && from === "accepted") return "deposit";
  if (to === "booked" && hasAfterStage(from)) return "booking";
  return hasAfterStage(from) && !hasAfterStage(to) ? "acceptance" : null;
}

const DAY = 86_400_000;
/** After how many days a wait turns amber, then red. The advisor gets longer than we do. */
const AGES = { us: [1, 3], advisor: [3, 7] } as const;

export type Waiting = { who: "us" | "advisor"; days: number; tone: "neutral" | "warning" | "danger"; text: string };

/**
 * "Waiting for us · 2 days", or null when nobody is being waited for. We are
 * waited for when the advisor acted last (staff_unread); the advisor is, once we
 * answered or sent the quote. `sentAt`: the last thing we sent them.
 */
export function waitingFor(q: { status: QuoteStatus; staffUnread: boolean; waitingSince: string | null; sentAt: string | null; /** The team is quoting: once the advisor has been answered, they are not who we wait for. */ quoting?: boolean; now?: number }): Waiting | null {
  if (!isOpen(q.status) || (q.quoting && !q.staffUnread)) return null;
  const who = q.staffUnread ? "us" : q.status === "deposit_paid" || q.status === "booked" ? null : "advisor";
  const since = who === "us" ? q.waitingSince : q.sentAt;
  if (!who || !since) return null;
  const days = Math.max(0, Math.floor(((q.now ?? Date.now()) - Date.parse(since)) / DAY));
  const [amber, red] = AGES[who];
  return { who, days, tone: days >= red ? "danger" : days >= amber ? "warning" : "neutral", text: `Waiting for ${who === "us" ? "us" : "the advisor"} · ${days === 0 ? "today" : days === 1 ? "1 day" : `${days} days`}` };
}

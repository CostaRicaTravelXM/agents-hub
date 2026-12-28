import "server-only";
import { createClient } from "@/lib/supabase/server";
import { usd } from "@/lib/hub/quote-after";
import { costaRicaWhen, heldArgs, type Held } from "@/lib/hub/quote-held";
import { CLOSED_STATUSES, QUOTE_STAGES, travelersLabel, tripDates, type TeamStage } from "@/lib/hub/quote-stages";
import { TIMELINE, waitingFor, type Quoting, type TimelineStatus, type Waiting } from "@/lib/hub/quote-timeline";
import { inStage, mineOrNobody } from "@/lib/hub/quotes";

/** The most cards one column holds; the rest are one press away, in the list. */
export const BOARD_COLUMN_MAX = 20;

export type BoardStatus = Exclude<TimelineStatus, "completed">;
export type BoardCard = {
  id: number;
  title: string;
  /** Where the team left it, which the advisor may not have been told yet. */
  status: TeamStage;
  /** The team's note while it works on the quote; only in that column. */
  quoting: Quoting | null;
  advisor: string;
  trip: string;
  total: string | null;
  /** Null: nobody owns it yet. */
  owner: string | null;
  mine: boolean;
  waiting: Waiting | null;
  /** Something waits its few minutes. `undo`: the held action, when the last thing done was a move and can be taken back from here. */
  held: { undo: number | null; closing: string | null } | null;
  planned: string | null;
  hasProposal: boolean;
};
export type BoardColumn = { status: BoardStatus; label: string; total: number; cards: BoardCard[] };

const lowest = (totals: (number | string | null | undefined)[]) => {
  const n = totals.filter((t) => t !== null && t !== undefined && t !== "").map(Number);
  return n.length ? `${n.length > 1 && Math.min(...n) !== Math.max(...n) ? "from " : ""}${usd(Math.min(...n))}` : null;
};

/**
 * The open requests as columns, one per stage. In each: what was just moved,
 * then the viewer's own before the ones nobody owns, then who waits for us
 * longest. `mine` leaves out what a colleague owns.
 * `nameless`: what to call an advisor whose name does not come (advisorWithoutName).
 */
export async function getQuoteBoard(viewerId: string, mine: boolean, nameless: string): Promise<BoardColumn[]> {
  const supabase = await createClient();
  const stages = TIMELINE.flatMap(({ status, label }) => (status === "completed" ? [] : [{ status, label }]));
  const lists = await Promise.all(
    stages.map(async ({ status }) => {
      let query = supabase
        .from("hub_quote_list")
        .select("id, title, status, advisor_name, advisor_email, advisor_company, start_date, end_date, flexible_dates, adults, children, owner_id, owner_name, staff_unread, waiting_since, status_changed_at, accepted_proposal_id, accepted_option_id, held_count, held_status, scheduled_for, quoting_since, quoting_note, quoting_by", { count: "exact" })
        .or(inStage(status))
        .order("held_until", { ascending: false, nullsFirst: false });
      if (mine) query = query.or(mineOrNobody(viewerId)).order("owner_id", { nullsFirst: false });
      const { data, count, error } = await query.order("waiting_since", { nullsFirst: false }).order("last_activity_at", { ascending: false }).order("id").limit(BOARD_COLUMN_MAX);
      if (error) throw error;
      return { rows: data, total: count ?? 0 };
    }),
  );

  const rows = lists.flatMap((l) => l.rows);
  const ids = rows.map((r) => r.id!);
  const [proposals, held, answers] = await Promise.all([
    supabase.from("hub_quote_proposals").select("id, quote_id, total_price, created_at").in("quote_id", ids).order("version", { ascending: false }),
    supabase.from("hub_quote_held").select("id, quote_id, kind, args").in("quote_id", rows.filter((r) => r.held_count).map((r) => r.id!)).eq("state", "held").eq("scheduled", false).neq("kind", "created").order("id"),
    // The newest first, so if there were ever too many to read, only the oldest waits would be off.
    supabase.from("hub_quote_messages").select("quote_id, created_at").in("quote_id", rows.filter((r) => !r.staff_unread).map((r) => r.id!)).eq("from_staff", true).neq("kind", "event").order("created_at", { ascending: false }),
  ]);
  const latest = new Map<number, NonNullable<typeof proposals.data>[number]>();
  for (const p of proposals.data ?? []) if (!latest.has(p.quote_id)) latest.set(p.quote_id, p);
  const shown = new Map(rows.map((r) => [r.id!, (proposals.data ?? []).find((p) => p.id === r.accepted_proposal_id) ?? latest.get(r.id!)]));
  const { data: options } = await supabase.from("hub_quote_proposal_options").select("id, proposal_id, total_price").in("proposal_id", [...shown.values()].flatMap((p) => (p ? [p.id] : [])));

  const card = (r: (typeof rows)[number], column: BoardStatus): BoardCard => {
    const id = r.id!;
    const waits = (held.data ?? []).filter((h) => h.quote_id === id);
    const last = waits.at(-1);
    const newQuote = waits.findLast((h) => h.kind === "proposal" || h.kind === "options");
    const args = newQuote ? heldArgs(newQuote as Pick<Held, "args">) : null;
    const sent = shown.get(id);
    const own = (options ?? []).filter((o) => o.proposal_id === sent?.id && (!r.accepted_option_id || o.id === r.accepted_option_id));
    const sentAt = [r.status_changed_at, latest.get(id)?.created_at, (answers.data ?? []).find((m) => m.quote_id === id)?.created_at].filter((d) => d !== undefined).sort().at(-1) ?? null;
    return {
      id,
      title: r.title ?? "",
      status: column,
      quoting: column === "quoting" && r.quoting_since ? { since: r.quoting_since, note: r.quoting_note, by: r.quoting_by } : null,
      advisor: [r.advisor_name || r.advisor_email || nameless, r.advisor_company].filter(Boolean).join(", "),
      trip: `${tripDates(r.start_date, r.end_date, r.flexible_dates ?? false)} · ${travelersLabel(r.adults ?? 1, r.children ?? 0)}`,
      total: args ? lowest(args.options ? args.options.map((o) => o.total_price) : [args.total_price]) : lowest(own.length ? own.map((o) => o.total_price) : [sent?.total_price]),
      owner: r.owner_id ? r.owner_name || "A team member" : null,
      mine: r.owner_id === viewerId,
      waiting: waits.length ? null : waitingFor({ status: column === "quoting" ? "request" : column, quoting: column === "quoting", staffUnread: Boolean(r.staff_unread), waitingSince: r.waiting_since, sentAt }),
      held: last ? { undo: last.kind === "status" ? last.id : null, closing: r.held_status && CLOSED_STATUSES.includes(r.held_status) ? QUOTE_STAGES[r.held_status].label : null } : null,
      planned: r.scheduled_for ? costaRicaWhen(r.scheduled_for) : null,
      hasProposal: latest.has(id) || Boolean(newQuote),
    };
  };
  return stages.map(({ status, label }, i) => ({ status, label, total: lists[i].total, cards: lists[i].rows.map((r) => card(r, status)) }));
}

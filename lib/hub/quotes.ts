import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/database.types";
import { CLOSED_STATUSES, advisorStage, isQuoteStatus, type TeamStage } from "@/lib/hub/quote-stages";
import { hubToday } from "@/lib/hub/today";
import { todayAnywhere } from "@/lib/hub/quote-dates";
import { DIGEST_DAYS_AHEAD } from "@/lib/hub/quote-desk";

export type Quote = Tables<"hub_quote_requests">;
export type QuoteMessage = Tables<"hub_quote_messages"> & { sender: { full_name: string | null } | null; files?: { id: number; name: string; size: number }[] };
export type QuoteProposal = Tables<"hub_quote_proposals">;
export type QuoteWithAdvisor = Quote & { advisor: { full_name: string | null; first_name?: string | null; email: string; company: string | null } | null };

export type QuoteListRow = Tables<"hub_quote_list">;
export type Paged<T> = { rows: T[]; total: number };

const LIST_COLUMNS =
  "id, title, status, destination, start_date, end_date, flexible_dates, adults, children, zoho_deal_id, zoho_deal_number, crm_sync_error, agent_unread, staff_unread, waiting_since, last_activity_at, close_kind, close_reason, close_note, follow_up_on, advisor_name, advisor_email, advisor_company, owner_id, owner_name, quote_valid_until, payment_due_on, held_count, held_until, scheduled_for, quoting_since, quoting_note";

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * For the advisor's own lists: the stage as the advisor is shown it. Zoho can
 * say "Quoted" before any quote was sent from the Hub; such a request is listed
 * as still being prepared, the same as on its page (advisorStage).
 */
async function asAdvisorSees(supabase: Client, rows: Quote[]): Promise<Quote[]> {
  const quoted = rows.filter((r) => r.status === "quoted").map((r) => r.id);
  if (!quoted.length) return rows;
  const { data } = await supabase.from("hub_quote_proposals").select("quote_id").in("quote_id", quoted).throwOnError();
  const withQuote = new Set((data ?? []).map((p) => p.quote_id));
  return rows.map((r) => (isQuoteStatus(r.status) ? { ...r, status: advisorStage(r.status, withQuote.has(r.id)) } : r));
}

/**
 * One page of the advisor's own requests, newest activity first, with the total
 * for the page links. Row level security also keeps it to their own rows.
 */
export async function listMyQuotes(userId: string, opts: { closed: boolean; from: number; to: number }): Promise<Paged<Quote>> {
  const supabase = await createClient();
  let query = supabase.from("hub_quote_requests").select("*", { count: "exact" }).eq("agent_id", userId);
  query = opts.closed ? query.in("status", ["completed", "lost", "cancelled"]) : query.not("status", "in", "(completed,lost,cancelled)");
  const { data, count, error } = await query.order("last_activity_at", { ascending: false }).order("id", { ascending: false }).range(opts.from, opts.to);
  // PGRST103: a page past the last one, which is only empty.
  if (error && error.code !== "PGRST103") throw error;
  return { rows: await asAdvisorSees(supabase, data ?? []), total: count ?? 0 };
}

/** The advisor's requests in progress, for Home. The stage is the one the advisor is shown. */
export async function listOpenQuotes(userId: string, limit = 3): Promise<Quote[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("hub_quote_requests")
    .select("*")
    .eq("agent_id", userId)
    .not("status", "in", "(completed,lost,cancelled)")
    .order("last_activity_at", { ascending: false })
    .limit(limit)
    .throwOnError();
  return asAdvisorSees(supabase, data ?? []);
}

export type QuoteThread = { quote: QuoteWithAdvisor; messages: QuoteMessage[]; proposals: QuoteProposal[] };

export async function getQuoteThread(id: number): Promise<QuoteThread | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const supabase = await createClient();
  const [{ data: quote }, { data: messages }, { data: proposals }] = await Promise.all([
    supabase.from("hub_quote_requests").select("*, advisor:profiles!hub_quote_requests_agent_id_fkey(full_name, first_name, email, company)").eq("id", id).maybeSingle().throwOnError(),
    // The latest 300 entries: enough for any real conversation, and a bound on the page.
    supabase.from("hub_quote_messages").select("*, sender:profiles(full_name), files:hub_quote_files(id, name, size)").eq("quote_id", id).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(300).throwOnError(),
    supabase.from("hub_quote_proposals").select("*").eq("quote_id", id).order("version", { ascending: false }).throwOnError(),
  ]);
  if (!quote) return null;
  return { quote, messages: (messages ?? []).reverse(), proposals: proposals ?? [] };
}

export type QuoteFilter = "open" | "unanswered" | "expiring" | "payments" | "follow_up" | "not_in_crm" | "closed" | "shut" | "all";

/** A team member's id, "none" for requests nobody owns yet, or `mine`: that person's and those nobody owns yet. */
export type OwnerFilterValue = string | { mine: string } | null;
/** "Mine" always carries the requests nobody has taken: a new one has no owner until someone answers it. */
export const mineOrNobody = (userId: string) => `owner_id.eq.${userId},owner_id.is.null`;
/**
 * The requests of one column of the board: the stage the team left them in,
 * even when the advisor has not been told yet. One that is being closed or
 * completed stays where it was until that leaves, so it can still be undone.
 */
export const inStage = (stage: TeamStage) => {
  const here = `or(held_status.is.null,held_status.in.(${CLOSED_STATUSES.join(",")}))`;
  // The view gives quoting_since only while the request has no quote.
  if (stage === "quoting") return `and(quoting_since.not.is.null,${here})`;
  return `held_status.eq.${stage},and(status.eq.${stage},${stage === "request" ? "quoting_since.is.null," : ""}${here})`;
};

/** A day some days from another, as YYYY-MM-DD. */
const plusDays = (isoDay: string, days: number) => new Date(Date.parse(`${isoDay}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * One page of requests for the team. `q` searches the request's name, the
 * destination, the Booking number and the advisor's name, email and agency; a
 * number alone also finds the request with that number.
 *
 * "unanswered" is Waiting for us: the advisor acted last (a new request, a
 * message, a change request, an acceptance) and nobody on the team has
 * answered with a reply, a quote or a stage change. Opening a request does not
 * answer it. The one waiting longest comes first.
 */
export async function listQuotesForStaff(opts: { filter: QuoteFilter; q: string; from: number; to: number; owner?: OwnerFilterValue; stage?: TeamStage | null }): Promise<Paged<QuoteListRow>> {
  const supabase = await createClient();
  let query = supabase.from("hub_quote_list").select(LIST_COLUMNS, { count: "exact" });
  if (opts.filter === "open") query = query.not("status", "in", "(completed,lost,cancelled)");
  if (opts.filter === "closed") query = query.in("status", ["completed", "lost", "cancelled"]);
  // "shut": closed before it was booked (not now, lost, cancelled), with the reason. "follow_up": closed as
  // "not now" whose follow-up date has come, by Costa Rica's day.
  if (opts.filter === "shut") query = query.in("status", ["lost", "cancelled"]);
  if (opts.filter === "follow_up") query = query.eq("status", "lost").eq("close_kind", "not_now").lte("follow_up_on", hubToday());
  if (opts.filter === "unanswered") query = query.eq("staff_unread", true).eq("held_count", 0);
  // The same two lists as the morning email: quotes whose last day is within three days or has passed,
  // and deposits or balances due within three days or overdue.
  if (opts.filter === "expiring") query = query.eq("status", "quoted").lte("quote_valid_until", plusDays(todayAnywhere(), DIGEST_DAYS_AHEAD));
  if (opts.filter === "payments") query = query.lte("payment_due_on", plusDays(hubToday(), DIGEST_DAYS_AHEAD));
  if (opts.owner === "none") query = query.is("owner_id", null);
  else if (typeof opts.owner === "string") query = query.eq("owner_id", opts.owner);
  else if (opts.owner) query = query.or(mineOrNobody(opts.owner.mine));
  if (opts.stage) query = query.or(inStage(opts.stage));
  if (opts.filter === "not_in_crm") query = query.is("zoho_deal_id", null);
  if (opts.q) {
    const like = `%${opts.q}%`;
    const parts = ["title", "destination", "zoho_deal_number", "advisor_name", "advisor_email", "advisor_company"].map((c) => `${c}.ilike.${like}`);
    if (/^\d{1,12}$/.test(opts.q)) parts.push(`id.eq.${opts.q}`);
    query = query.or(parts.join(","));
  }
  query =
    opts.filter === "unanswered"
      ? query.order("waiting_since", { ascending: true, nullsFirst: false })
      : opts.filter === "follow_up"
        ? query.order("follow_up_on", { ascending: true })
        : opts.filter === "expiring"
          ? query.order("quote_valid_until", { ascending: true })
          : opts.filter === "payments"
            ? query.order("payment_due_on", { ascending: true })
        : query.order("last_activity_at", { ascending: false });
  const { data, count } = await query.order("id", { ascending: false }).range(opts.from, opts.to);
  return { rows: (data ?? []) as QuoteListRow[], total: count ?? 0 };
}

/** How many requests closed as "not now" are due for a follow-up today (Costa Rica's day). */
export async function countFollowUps(): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase
    .from("hub_quote_closing")
    .select("quote_id, hub_quote_requests!inner(id)", { count: "exact", head: true })
    .eq("hub_quote_requests.status", "lost")
    .eq("hub_quote_requests.close_kind", "not_now")
    .lte("follow_up_on", hubToday());
  return count ?? 0;
}

/** Emails from advisors waiting in "Emails to assign". Null while the mailbox has never been read: there is nothing to show yet. */
export async function countEmailsToAssign(): Promise<number | null> {
  const supabase = await createClient();
  const [{ data: state }, { count }] = await Promise.all([
    supabase.from("hub_mailbox_state").select("id").maybeSingle(),
    supabase.from("hub_inbound_emails").select("id", { count: "exact", head: true }).eq("state", "assign").or("known_as.not.is.null,suggested_quote_id.not.is.null"),
  ]);
  return state ? (count ?? 0) : null;
}

/** What the advisor is shown as the reference: Zoho's Booking number once there is one. */
export function quoteRef(q: Pick<Quote, "id" | "zoho_deal_number">): string {
  return q.zoho_deal_number ?? `Request #${q.id}`;
}

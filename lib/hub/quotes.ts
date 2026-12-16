import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/database.types";

export type Quote = Tables<"hub_quote_requests">;
export type QuoteMessage = Tables<"hub_quote_messages"> & { sender: { full_name: string | null } | null };
export type QuoteProposal = Tables<"hub_quote_proposals">;
export type QuoteWithAdvisor = Quote & { advisor: { full_name: string | null; email: string; company: string | null } | null };

export type QuoteListRow = Tables<"hub_quote_list">;
export type Paged<T> = { rows: T[]; total: number };

const LIST_COLUMNS =
  "id, title, status, destination, start_date, end_date, flexible_dates, adults, children, zoho_deal_id, zoho_deal_number, crm_sync_error, agent_unread, staff_unread, last_activity_at, advisor_name, advisor_email, advisor_company";

/**
 * One page of the advisor's own requests, newest activity first, with the total
 * for the page links. Row level security also keeps it to their own rows.
 */
export async function listMyQuotes(userId: string, opts: { closed: boolean; from: number; to: number }): Promise<Paged<Quote>> {
  const supabase = await createClient();
  let query = supabase.from("hub_quote_requests").select("*", { count: "exact" }).eq("agent_id", userId);
  query = opts.closed ? query.in("status", ["completed", "lost", "cancelled"]) : query.not("status", "in", "(completed,lost,cancelled)");
  const { data, count } = await query.order("last_activity_at", { ascending: false }).order("id", { ascending: false }).range(opts.from, opts.to);
  return { rows: data ?? [], total: count ?? 0 };
}

export async function listOpenQuotes(userId: string, limit = 3): Promise<Quote[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("hub_quote_requests")
    .select("*")
    .eq("agent_id", userId)
    .not("status", "in", "(completed,lost,cancelled)")
    .order("last_activity_at", { ascending: false })
    .limit(limit);
  return data ?? [];
}

export type QuoteThread = { quote: QuoteWithAdvisor; messages: QuoteMessage[]; proposals: QuoteProposal[] };

export async function getQuoteThread(id: number): Promise<QuoteThread | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const supabase = await createClient();
  const [{ data: quote }, { data: messages }, { data: proposals }] = await Promise.all([
    supabase.from("hub_quote_requests").select("*, advisor:profiles!hub_quote_requests_agent_id_fkey(full_name, email, company)").eq("id", id).maybeSingle(),
    // The latest 300 entries: enough for any real conversation, and a bound on the page.
    supabase.from("hub_quote_messages").select("*, sender:profiles(full_name)").eq("quote_id", id).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(300),
    supabase.from("hub_quote_proposals").select("*").eq("quote_id", id).order("version", { ascending: false }),
  ]);
  if (!quote) return null;
  return { quote, messages: (messages ?? []).reverse(), proposals: proposals ?? [] };
}

export type QuoteFilter = "open" | "unanswered" | "not_in_crm" | "closed" | "all";

/**
 * One page of requests for the team. `q` searches the request's name, the
 * destination, the Booking number and the advisor's name, email and agency; a
 * number alone also finds the request with that number.
 */
export async function listQuotesForStaff(opts: { filter: QuoteFilter; q: string; from: number; to: number }): Promise<Paged<QuoteListRow>> {
  const supabase = await createClient();
  let query = supabase.from("hub_quote_list").select(LIST_COLUMNS, { count: "exact" });
  if (opts.filter === "open") query = query.not("status", "in", "(completed,lost,cancelled)");
  if (opts.filter === "closed") query = query.in("status", ["completed", "lost", "cancelled"]);
  if (opts.filter === "unanswered") query = query.eq("staff_unread", true);
  if (opts.filter === "not_in_crm") query = query.is("zoho_deal_id", null);
  if (opts.q) {
    const like = `%${opts.q}%`;
    const parts = ["title", "destination", "zoho_deal_number", "advisor_name", "advisor_email", "advisor_company"].map((c) => `${c}.ilike.${like}`);
    if (/^\d{1,12}$/.test(opts.q)) parts.push(`id.eq.${opts.q}`);
    query = query.or(parts.join(","));
  }
  const { data, count } = await query.order("last_activity_at", { ascending: false }).order("id", { ascending: false }).range(opts.from, opts.to);
  return { rows: (data ?? []) as QuoteListRow[], total: count ?? 0 };
}

export async function countUnansweredQuotes(): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase.from("hub_quote_requests").select("id", { count: "exact", head: true }).eq("staff_unread", true);
  return count ?? 0;
}

/** What the advisor is shown as the reference: Zoho's Booking number once there is one. */
export function quoteRef(q: Pick<Quote, "id" | "zoho_deal_number">): string {
  return q.zoho_deal_number ?? `Request #${q.id}`;
}

import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { StaffNote, TeamMember } from "@/components/quotes/staff-desk";
import type { Quoting } from "@/lib/hub/quote-timeline";
import { sortByOrder } from "@/lib/hub/faqs";
import type { SavedReply } from "@/lib/hub/saved-replies";

/**
 * What only the team sees on a request: its owner, the private notes and the
 * history of owners. Read with the signed-in person's own access, and the
 * database gives these tables to the team alone (hub_quote_owners,
 * hub_quote_staff_notes). Used by the Admin pages only.
 */

/** The team members who can answer quotes, by name. */
export async function listQuoteTeam(): Promise<{ team: TeamMember[]; names: Map<string, string> }> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("hub_quote_team");
  const all = data ?? [];
  return { team: all.filter((t) => t.can_own).map((t) => ({ id: t.id, name: t.full_name })), names: new Map(all.map((t) => [t.id, t.full_name])) };
}

export type StaffPrefs = { quotes_view: "board" | "list"; quotes_scope: "mine" | "everyone"; menu: "simple" | "advanced" };

/** What this team member chose to see first. Until they choose: the board, with their own requests, and the simple menu. Memoised per request: the layout and the page both ask. */
export const getStaffPrefs = cache(async (userId: string): Promise<StaffPrefs> => {
  const supabase = await createClient();
  const { data } = await supabase.from("hub_staff_prefs").select("quotes_view, quotes_scope, menu").eq("user_id", userId).maybeSingle();
  return { quotes_view: data?.quotes_view === "list" ? "list" : "board", quotes_scope: data?.quotes_scope === "everyone" ? "everyone" : "mine", menu: data?.menu === "advanced" ? "advanced" : "simple" };
});

/** The saved replies of the team, in the order the team gave them. */
export async function listSavedReplies(): Promise<SavedReply[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("hub_saved_replies").select("id, title, body, sort_order, created_at");
  if (error) throw error;
  return sortByOrder(data).map(({ id, title, body }) => ({ id, title, body }));
}

export type QuoteDesk = { owner: { id: string; name: string } | null; quoting: Quoting | null; team: TeamMember[]; notes: StaffNote[] };

export async function getQuoteDesk(quoteId: number, viewerId: string): Promise<QuoteDesk> {
  const supabase = await createClient();
  const [{ data: owner }, { data: working }, { data: notes }, { team, names }] = await Promise.all([
    supabase.from("hub_quote_owners").select("owner_id").eq("quote_id", quoteId).maybeSingle(),
    supabase.from("hub_quote_working").select("note, started_at, by_id").eq("quote_id", quoteId).maybeSingle(),
    supabase.from("hub_quote_staff_notes").select("id, kind, body, created_at, author_id").eq("quote_id", quoteId).order("id", { ascending: false }).limit(200),
    listQuoteTeam(),
  ]);
  // Times are written for Costa Rica, where the desk works.
  const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Costa_Rica" });
  return {
    owner: owner ? { id: owner.owner_id, name: names.get(owner.owner_id) ?? "A team member" } : null,
    quoting: working ? { since: working.started_at, note: working.note, by: working.by_id ? (names.get(working.by_id) ?? "A former team member") : null } : null,
    team,
    notes: (notes ?? []).map((n) => ({ id: n.id, kind: n.kind, body: n.body, createdAt: n.created_at, when: when(n.created_at), author: n.author_id ? (names.get(n.author_id) ?? "A former team member") : "The team", mine: n.author_id === viewerId })),
  };
}

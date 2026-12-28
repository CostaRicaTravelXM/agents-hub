import "server-only";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import type { NotificationEmail } from "@/lib/hub/email-templates";
import { issueColleagueLink } from "@/lib/hub/quote-link";
import { LINK_DAYS } from "@/lib/hub/quote-link-token";
import { STOP_LABEL, colleagueEmail, colleagueEmailLeaves } from "@/lib/hub/quote-colleagues";

type Service = ReturnType<typeof createServiceClient>;

/** The page behind "Stop sending me emails about this quote". */
export const stopPath = (token: string) => `/stop-quote-emails?t=${token}`;

/**
 * Turns a queued copy into the email for one person in copy, when it is about
 * to leave: their own link (made now, replacing their earlier one), who added
 * them, and the way out. Null when they are no longer in copy, or the request
 * was cancelled or deleted: the email is then not sent.
 */
export async function prepareColleagueEmail(
  supabase: Service,
  colleagueId: number,
  outboxId: number,
  payload: NotificationEmail & { intro?: boolean },
  appUrl: string,
): Promise<{ payload: NotificationEmail; footer: string; stopUrl: string; stopLabel: string } | null> {
  const { data: c } = await supabase.from("hub_quote_colleagues").select("id, quote_id, name, added_by_staff, stop_token, removed_at").eq("id", colleagueId).maybeSingle();
  if (!c) return null;
  const [{ data: quote }, { count: proposals }] = await Promise.all([
    supabase.from("hub_quote_requests").select("id, status, advisor:profiles!hub_quote_requests_agent_id_fkey(full_name)").eq("id", c.quote_id).maybeSingle(),
    supabase.from("hub_quote_proposals").select("id", { count: "exact", head: true }).eq("quote_id", c.quote_id),
  ]);
  if (!colleagueEmailLeaves({ removedAt: c.removed_at }, quote)) return null;
  const link = await issueColleagueLink(supabase, c.id, outboxId);
  if (!link) return null;
  const made = colleagueEmail(
    { ...payload, href: link },
    { name: c.name, advisorName: quote!.advisor?.full_name ?? null, addedByStaff: c.added_by_staff, quoteReady: Boolean(proposals), days: LINK_DAYS, canReply: Boolean(env.quoteReplyTo) },
  );
  return { ...made, stopUrl: `${appUrl}${stopPath(c.stop_token)}`, stopLabel: STOP_LABEL };
}

export type Colleague = { id: number; email: string; name: string | null; addedByStaff: boolean; addedByName: string | null; addedAt: string };

/**
 * Who is in copy on a request, for its page. Read as the signed-in person: the
 * database shows the rows to the team and to the advisor the request belongs to.
 */
export async function listColleagues(quoteId: number): Promise<Colleague[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("hub_quote_colleagues").select("id, email, name, added_by, added_by_staff, created_at").eq("quote_id", quoteId).is("removed_at", null).order("id");
  const rows = data ?? [];
  const ids = [...new Set(rows.map((r) => r.added_by).filter((v): v is string => Boolean(v)))];
  const { data: people } = ids.length ? await supabase.from("profiles").select("id, full_name").in("id", ids) : { data: [] };
  const names = new Map((people ?? []).map((p) => [p.id, p.full_name]));
  return rows.map((r) => ({ id: r.id, email: r.email, name: r.name, addedByStaff: r.added_by_staff, addedByName: (r.added_by && names.get(r.added_by)) || null, addedAt: r.created_at }));
}

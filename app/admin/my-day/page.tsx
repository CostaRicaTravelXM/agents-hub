import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { CalendarClock, CheckCheck, ChevronRight, HandCoins, Hourglass, MessageCircleReply, PhoneCall, type LucideIcon } from "lucide-react";
import { advisorWithoutName, requirePermission } from "@/lib/auth";
import { DIGEST_LIST_MAX, buildDeskDigest, longDay, type DeskLine, type DeskSectionKey } from "@/lib/hub/quote-desk";
import { getStaffPrefs } from "@/lib/hub/quote-desk-queries";
import { readDeskLines } from "@/lib/hub/quote-desk-run";
import { releaseDueQuotes } from "@/lib/hub/quote-hold";
import { waitingFor } from "@/lib/hub/quote-timeline";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { Tour } from "@/components/shell/tour";
import { KeepFresh, StaffSwitch } from "@/components/quotes/staff-switch";
import { Badge } from "@/components/ui/surface";

export const metadata: Metadata = { title: "My day" };

/** `empty`: what the list says when there is nothing in it. Without it, an empty list is left out. */
const LISTS: Record<DeskSectionKey, { icon: LucideIcon; empty?: string }> = {
  first_answer: { icon: Hourglass, empty: "Every request has a first answer." },
  advisor_replied: { icon: MessageCircleReply, empty: "No advisor is waiting for a reply." },
  expiring: { icon: CalendarClock, empty: "No quote is about to expire." },
  payments: { icon: HandCoins },
  follow_up: { icon: PhoneCall },
};

/** The morning email, live: what needs an answer today, one press from the request. */
export default async function MyDayPage() {
  const viewer = await requirePermission("quotes");
  after(releaseDueQuotes);
  const [prefs, all] = await Promise.all([getStaffPrefs(viewer.id), readDeskLines(createServiceClient())]);
  // The lists are read past row level security, so the rule for people's names (can_view_people() in the database) is applied here.
  const nameless = advisorWithoutName(viewer);
  const rows = nameless === "The advisor" ? all.map((r) => ({ ...r, advisor_name: nameless })) : all;
  const mine = prefs.quotes_scope === "mine";
  const now = new Date();
  // "Mine" starts with this person's own; the ones nobody owns follow, so a new request is never out of sight.
  const parts = (mine ? [rows.filter((r) => r.owner_id === viewer.id), rows.filter((r) => !r.owner_id)] : [rows]).map((part) => buildDeskDigest(part, now, part.length));
  const sections = parts[0].sections.map((s, i) => ({ ...s, lines: parts.flatMap((p) => p.sections[i].lines), total: parts.reduce((n, p) => n + p.sections[i].total, 0) }));
  const shown = sections.map((s) => ({ ...s, lines: s.lines.slice(0, DIGEST_LIST_MAX) }));

  // An answer that waits its few minutes: the request is still listed when its quote expires, and says so.
  const supabase = await createClient();
  const { data: waits } = await supabase.from("hub_quote_held").select("quote_id").eq("state", "held").eq("scheduled", false).in("quote_id", shown.flatMap((s) => s.lines.map((l) => l.quoteId)));
  const held = new Set(waits?.map((h) => h.quote_id));

  const chip = (key: DeskSectionKey, line: DeskLine) => {
    if (held.has(line.quoteId)) return <Badge data-held>Waiting to be sent</Badge>;
    // In the first two lists the wait says it all; in the others, the date.
    const row = key === "first_answer" || key === "advisor_replied" ? rows.find((r) => r.quote_id === line.quoteId && r.section === key) : null;
    const wait = row ? waitingFor({ status: row.status, staffUnread: true, waitingSince: row.since, sentAt: null, now: now.getTime() }) : null;
    if (wait) return <Badge data-waiting={wait.who} data-tone={wait.tone} tone={wait.tone}>{wait.text}</Badge>;
    const late = /^expired| overdue /.test(line.detail);
    return <Badge data-late={late} tone={late ? "danger" : key === "follow_up" ? "neutral" : "warning"}>{line.detail.charAt(0).toUpperCase() + line.detail.slice(1)}</Badge>;
  };
  return (
    <>
      <KeepFresh />
      <AdminHeader title="My day" description={longDay(parts[0].day)} actions={<StaffSwitch pref="quotes_scope" value={prefs.quotes_scope} />} />
      {mine ? <p className="-mt-3 mb-6 text-[15px] text-muted">Yours first, then the ones nobody has taken yet.</p> : null}
      <div className="space-y-6">
        {shown.map((s) => {
          const { icon: Icon, empty } = LISTS[s.key];
          if (!s.total && !empty) return null;
          return (
            <section key={s.key} data-list={s.key} data-tour={s.key === "first_answer" ? "my-day-list" : undefined} aria-labelledby={`day-${s.key}`} className="rounded-lg bg-card shadow-card">
              <div className="flex items-center gap-3 px-4 py-4 md:px-6">
                <Icon aria-hidden className="size-6 shrink-0 stroke-[1.75] text-ink" />
                <h2 id={`day-${s.key}`} className="min-w-0 font-ui text-[18px] leading-snug font-semibold text-ink">
                  {s.title}
                </h2>
                <span data-count className="ml-auto grid h-8 min-w-8 shrink-0 place-items-center rounded-pill bg-sunken px-2.5 font-ui text-[16px] font-semibold text-ink tabular-nums">
                  {s.total}
                </span>
              </div>
              {s.total ? (
                <ul className="divide-y divide-line border-t border-line">
                  {s.lines.map((l) => (
                    <li key={`${l.quoteId} ${l.detail}`}>
                      <Link href={l.href} className="flex flex-col items-start gap-2.5 px-4 py-4 transition-colors duration-120 ease-standard hover:bg-page sm:flex-row sm:items-center sm:gap-5 md:px-6">
                        <span className="w-full min-w-0 sm:w-auto sm:flex-1">
                          <span className="line-clamp-2 font-ui text-[16px] leading-snug font-semibold break-words text-ink">{l.title}</span>
                          <span className="mt-1 block text-[15px] break-words text-body">
                            {l.advisor} · {l.ref}
                          </span>
                          <span data-owner-cell className={l.owner ? "mt-0.5 block text-[15px] text-muted" : "mt-0.5 block text-[15px] font-semibold text-ink"}>
                            {l.owner ? (rows.find((r) => r.quote_id === l.quoteId)?.owner_id === viewer.id ? "Yours" : `Owner: ${l.owner}`) : "Nobody yet"}
                          </span>
                        </span>
                        {chip(s.key, l)}
                        <ChevronRight aria-hidden className="hidden size-5 shrink-0 stroke-[1.75] text-muted sm:block" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="flex items-center gap-2.5 border-t border-line px-4 py-4 text-[16px] text-body md:px-6">
                  <CheckCheck aria-hidden className="size-5 shrink-0 stroke-[1.75] text-primary" /> {empty}
                </p>
              )}
              {s.total > s.lines.length ? (
                <Link href={`${s.moreHref}${mine ? "&owner=mine" : ""}`} className="flex min-h-14 items-center border-t border-line px-4 font-ui text-[15px] font-semibold text-link hover:text-link-hover md:px-6">
                  See all in Quotes
                </Link>
              ) : null}
            </section>
          );
        })}
      </div>
      <Tour name="admin.my-day" />
    </>
  );
}

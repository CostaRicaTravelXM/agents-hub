import type { Metadata } from "next";
import Link from "next/link";
import { RotateCcw } from "lucide-react";
import { can, requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { mailConfigured } from "@/lib/mail";
import { AdminHeader, Panel } from "@/components/admin/ui";
import { BroadcastForm, type BroadcastDraft } from "@/components/admin/broadcast-form";
import { HUB_NAV } from "@/components/shell/nav-config";
import { Pagination, SearchBox, pageFrom, pageRange, searchTerm } from "@/components/ui/pagination";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Notifications" };

const SENT_PAGE = 10;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The Hub pages a notification can open, by the names advisors see in the menu. */
const DESTINATIONS = HUB_NAV.filter((i) => !i.external).map((i) => ({ href: i.href, label: i.label }));

export default async function AdminNotificationsPage({ searchParams }: PageProps<"/admin/notifications">) {
  const viewer = await requirePermission("notifications");
  const canSend = can(viewer, "notifications", "create");
  const sp = await searchParams;
  const q = searchTerm(sp.q);
  const page = pageFrom(sp.page);
  const [from, to] = pageRange(page, SENT_PAGE);
  const again = typeof sp.again === "string" && UUID.test(sp.again) ? sp.again : null;
  const supabase = await createClient();

  let sent = supabase.from("hub_broadcast_list").select("id, title, body, href, send_email, email_count, recipient_count, read_count, sender_name, created_at", { count: "exact" });
  if (q) sent = sent.or(`title.ilike.%${q}%,body.ilike.%${q}%`);

  const [{ data: groups }, { data: sends, count }, { data: source }] = await Promise.all([
    supabase.from("groups").select("id, name, group_members(count)").order("name"),
    sent.order("created_at", { ascending: false }).range(from, to),
    again ? supabase.from("hub_broadcasts").select("id, title, body, href, audience, group_ids, send_email").eq("id", again).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const draft: BroadcastDraft | null = source
    ? { id: source.id, title: source.title, body: source.body, href: source.href ?? "", audience: source.audience === "groups" ? "groups" : "all", groupIds: source.group_ids ?? [], sendEmail: source.send_email }
    : null;
  const keep = { q: q || undefined };
  const againHref = (id: string) => `/admin/notifications?again=${id}${q ? `&q=${encodeURIComponent(q)}` : ""}${page > 1 ? `&page=${page}` : ""}#new-notification`;

  return (
    <>
      <div className="lg:pr-16">
        <AdminHeader title="Notifications" description="Send a message to every advisor, or to the advisors of a group. It shows in their bell; you choose whether it is also emailed." />
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,520px)_minmax(0,1fr)] xl:items-start">
        <div id="new-notification" className="scroll-mt-6">
          <Panel title={draft ? "Send again" : "New notification"} description={draft ? "A copy of one you sent before. Change what you need, then review and send." : undefined}>
            {canSend ? (
              <BroadcastForm
                key={draft?.id ?? "new"}
                groups={(groups ?? []).map((g) => ({ id: g.id, name: g.name, members: g.group_members[0]?.count ?? 0 }))}
                destinations={DESTINATIONS}
                emailReady={mailConfigured()}
                draft={draft}
              />
            ) : (
              <p className="text-[15px] text-muted">Your role can see what was sent but not send. Ask an admin if you need to.</p>
            )}
          </Panel>
        </div>

        <div className="min-w-0">
          <h2 className="mb-3 font-ui text-[18px] font-semibold text-ink">Sent</h2>
          <SearchBox action="/admin/notifications" value={q} label="Search sent notifications" placeholder="Words from the title or the message" className="mb-4" />
          {sends?.length ? (
            <>
              <ul className="divide-y divide-line rounded-lg bg-card shadow-card">
                {sends.map((b) => {
                  const place = b.href ? (DESTINATIONS.find((d) => d.href === b.href)?.label ?? b.href) : null;
                  return (
                    <li key={b.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:gap-4 md:p-5">
                      <div className="min-w-0 flex-1">
                        <p className="font-ui text-[16px] font-semibold break-words text-ink">{b.title}</p>
                        <p className="mt-0.5 line-clamp-2 text-[15px] break-words text-body">{b.body}</p>
                        <p className="mt-2 text-[14px] text-muted">
                          {b.send_email ? `Hub and email (${b.email_count} sent)` : "Hub only"} · {b.recipient_count} advisor{b.recipient_count === 1 ? "" : "s"} · {b.read_count} read
                          {place ? <span className="break-words"> · Opens {place}</span> : null}
                        </p>
                        <p className="text-[14px] text-muted">
                          {b.created_at ? formatDate(b.created_at) : ""}
                          {b.sender_name ? ` · ${b.sender_name}` : ""}
                        </p>
                      </div>
                      {canSend ? (
                        <Link
                          href={againHref(b.id!)}
                          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 self-start rounded-pill border border-control bg-card px-4 font-ui text-[15px] font-semibold whitespace-nowrap text-ink transition-colors duration-120 ease-standard hover:border-ink"
                        >
                          <RotateCcw aria-hidden className="size-4 stroke-[2]" /> Send again
                          <span className="sr-only">: {b.title}</span>
                        </Link>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              <Pagination base="/admin/notifications" params={keep} page={page} total={count ?? 0} size={SENT_PAGE} noun={["notification", "notifications"]} />
            </>
          ) : (
            <p className="rounded-lg bg-sunken p-6 text-[15px] text-muted">{q ? "No sent notification matches. Try other words." : "Nothing sent yet."}</p>
          )}
        </div>
      </div>
    </>
  );
}

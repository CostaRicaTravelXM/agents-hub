import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Check, Download, Search, SlidersHorizontal, Users } from "lucide-react";
import { can, requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { MoreMenu } from "@/components/admin/editor";
import { ListEmpty } from "@/components/admin/list-empty";
import { AdminHeader, Table, Td, TdMain, Th } from "@/components/admin/ui";
import { Tour } from "@/components/shell/tour";
import { InviteAgent } from "@/components/admin/invite-agent";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/overlay";
import { Badge, ProgressBar } from "@/components/ui/surface";
import { Pagination, pageFrom, pageRange, searchTerm } from "@/components/ui/pagination";
import { cn, formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Agents" };

const ROLES = [
  { id: "agent", label: "Agents" },
  { id: "staff", label: "Staff" },
  { id: "all", label: "Everyone" },
];

export default async function AgentsPage({ searchParams }: PageProps<"/admin/agents">) {
  const viewer = await requirePermission("agents");
  const sp = await searchParams;
  const q = searchTerm(sp.q);
  const page = pageFrom(sp.page);
  const [from, to] = pageRange(page);
  const role = ROLES.some((r) => r.id === sp.role) ? String(sp.role) : "agent";
  const supabase = await createClient();

  const zohoOnly = sp.zoho === "missing";
  const clientOnly = sp.client === "1";
  const soldOnly = sp.sold === "1";
  // Sign-ups that never confirmed their email (mostly bots) stay out of the list unless asked for.
  const unconfirmedOnly = sp.unconfirmed === "1";

  const OWED = "signup_owed.is.true,profile_owed.is.true";
  // Each number is what the list shows for that filter alone, with Agents, Staff or Everyone as chosen.
  const inRole = (unconfirmed: boolean) => {
    const all = supabase.from("agent_summary").select("id", { count: "exact", head: true }).eq("unconfirmed_signup", unconfirmed);
    return role === "agent" ? all.eq("role", "agent") : role === "staff" ? all.in("role", ["admin", "content_manager"]) : all;
  };
  const counts = await Promise.all([inRole(unconfirmedOnly).is("has_client_now", true), inRole(unconfirmedOnly).is("sold_before", true), inRole(unconfirmedOnly).or(OWED), inRole(true)]);
  const [clientCount, soldCount, zohoCount, unconfirmedCount] = counts.map(({ count, error }) => {
    if (error || count === null) throw new Error(`agents count: ${error?.message}`);
    return count;
  });
  const href = (patch: { role?: string; zoho?: boolean; unconfirmed?: boolean; client?: boolean; sold?: boolean }) => {
    const next = { role, zoho: zohoOnly, unconfirmed: unconfirmedOnly, client: clientOnly, sold: soldOnly, ...patch };
    return `/admin/agents?role=${next.role}${next.zoho ? "&zoho=missing" : ""}${next.unconfirmed ? "&unconfirmed=1" : ""}${next.client ? "&client=1" : ""}${next.sold ? "&sold=1" : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  };
  const filters = [
    { label: "Has a client now", on: clientOnly, count: clientCount, href: href({ client: !clientOnly }), hint: "They said, right after signing up, that they have a client for Costa Rica now" },
    { label: "Sold Costa Rica before", on: soldOnly, count: soldCount, href: href({ sold: !soldOnly }), hint: "They said they have sold Costa Rica: a few trips, or regularly" },
    { label: "Not in Zoho", on: zohoOnly, count: zohoCount, href: href({ zoho: !zohoOnly }), hint: "Their sign-up or completed profile has not reached Zoho" },
    { label: "Unconfirmed", on: unconfirmedOnly, count: unconfirmedCount, href: href({ unconfirmed: !unconfirmedOnly }), hint: "They never confirmed their email, so they are not in the list" },
  ].filter((f) => f.count || f.on);
  const hidden = filters.filter((f) => !f.on && f.label !== "Has a client now");
  const toggle = (on: boolean) =>
    cn(
      "inline-flex h-11 items-center rounded-md border px-3 font-ui text-[15px] font-semibold transition-colors duration-120",
      on ? "border-ink bg-ink text-cloudy" : "border-line bg-card text-body shadow-card hover:bg-sunken",
    );

  let query = supabase.from("agent_summary").select("*", { count: "exact" }).order("last_activity_at", { ascending: false, nullsFirst: false }).order("id");
  query = query.eq("unconfirmed_signup", unconfirmedOnly);
  if (role === "agent") query = query.eq("role", "agent");
  if (role === "staff") query = query.in("role", ["admin", "content_manager"]);
  if (zohoOnly) query = query.or(OWED);
  if (clientOnly) query = query.is("has_client_now", true);
  if (soldOnly) query = query.is("sold_before", true);
  if (q) {
    query = query.or(`full_name.ilike.%${q}%,email.ilike.%${q}%,company.ilike.%${q}%,country.ilike.%${q}%`);
  }
  const { data: people, count, error } = await query.range(from, to);
  // A page past the end, for example from an old bookmark: back to the first one.
  if (error?.code === "PGRST103") redirect(href({}));
  if (error) throw new Error(`agents list: ${error.message}`);

  return (
    <>
      <AdminHeader
        title="Agents"
        description="The advisors who have an account in the Hub."
        actions={
          <>
            <MoreMenu>
              <MenuItem asChild>
                <a href="/api/admin/export?type=enrollments">
                  <Download aria-hidden /> Download everyone’s courses for Excel
                </a>
              </MenuItem>
            </MoreMenu>
            {can(viewer, "agents", "create") ? <InviteAgent /> : null}
          </>
        }
      />

      <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <form className="relative md:w-96" role="search" data-tour="search">
          <input type="hidden" name="role" value={role} />
          {zohoOnly ? <input type="hidden" name="zoho" value="missing" /> : null}
          {unconfirmedOnly ? <input type="hidden" name="unconfirmed" value="1" /> : null}
          {clientOnly ? <input type="hidden" name="client" value="1" /> : null}
          {soldOnly ? <input type="hidden" name="sold" value="1" /> : null}
          <label htmlFor="agent-q" className="sr-only">
            Search agents
          </label>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 stroke-[1.75] text-muted" />
          <input
            id="agent-q"
            name="q"
            defaultValue={q}
            placeholder="Name, email, agency or country"
            className="h-11 w-full rounded-pill border border-control bg-card pr-4 pl-11 text-[15px] text-ink placeholder:text-muted focus-visible:border-ink focus-visible:outline-none"
          />
        </form>
        <div data-tour="agent-filters" className="flex flex-wrap items-center gap-3">
          {/* The one asked for every day, and whichever is on. The rest wait in "More filters". */}
          {filters
            .filter((f) => f.on || f.label === "Has a client now")
            .map((f) => (
              <Link key={f.label} href={f.href} aria-pressed={f.on} title={f.hint} className={toggle(f.on)}>
                {f.on ? <Check aria-hidden className="mr-1.5 size-4 stroke-[2.5]" /> : null}
                {f.label} ({f.count})
              </Link>
            ))}
          {hidden.length ? (
            <Menu modal={false}>
              <MenuTrigger asChild>
                <Button variant="secondary" size="sm" className="h-11">
                  <SlidersHorizontal aria-hidden /> More filters
                </Button>
              </MenuTrigger>
              <MenuContent>
                {hidden.map((f) => (
                  <MenuItem key={f.label} asChild title={f.hint}>
                    <Link href={f.href}>
                      {f.label} ({f.count})
                    </Link>
                  </MenuItem>
                ))}
              </MenuContent>
            </Menu>
          ) : null}
        <div role="group" aria-label="Filter by role" className="inline-flex rounded-md border border-line bg-card p-1 shadow-card">
          {ROLES.map((r) => (
            <Link
              key={r.id}
              href={href({ role: r.id })}
              aria-current={r.id === role ? "true" : undefined}
              className={cn(
                "inline-flex h-9 items-center rounded-sm px-3 font-ui text-[15px] font-semibold transition-colors duration-120",
                r.id === role ? "bg-ink text-cloudy" : "text-body hover:bg-sunken",
              )}
            >
              {r.label}
            </Link>
          ))}
        </div>
        </div>
      </div>

      {people.length ? (
        <Table>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Agency</Th>
              <Th>Courses finished</Th>
              <Th>Last active</Th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id} className="transition-colors duration-120 hover:bg-page">
                <TdMain>
                  <Link href={`/admin/agents/${p.id}`} title={p.full_name ?? p.email ?? undefined} className="block truncate font-semibold text-ink hover:text-link">
                    {p.full_name ?? p.email}
                  </Link>
                  <p className="truncate text-[15px] text-muted" title={p.email ?? undefined}>
                    {p.email}
                  </p>
                  {p.role !== "agent" && p.role ? <Badge tone="inverse" className="mt-1">{p.role === "admin" ? "Admin" : "Team"}</Badge> : null}
                  {p.unconfirmed_signup ? <Badge tone="neutral" className="mt-1">Email not confirmed</Badge> : null}
                  {(p.signup_owed || p.profile_owed) && !p.unconfirmed_signup ? <Badge tone="neutral" className="mt-1">Not in Zoho</Badge> : null}
                  {p.has_client_now ? <Badge tone="neutral" className="mt-1">Has a client now</Badge> : null}
                </TdMain>
                <Td className="min-w-[132px]">
                  {p.company ?? "–"}
                  <p className="text-[15px] text-muted">{p.country}</p>
                </Td>
                <Td>
                  <div className="flex items-center gap-2 whitespace-nowrap">
                    <ProgressBar value={Number(p.avg_progress ?? 0)} className="w-20" label="Average progress" />
                    <span className="tabular-nums">
                      {p.completed_courses} of {p.enrollments}
                    </span>
                  </div>
                </Td>
                <Td className="whitespace-nowrap text-muted">{p.last_activity_at ? formatDate(p.last_activity_at) : "Not started"}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : (
        <ListEmpty
          icon={<Users aria-hidden />}
          clear={q || filters.some((f) => f.on) ? `/admin/agents${role === "agent" ? "" : `?role=${role}`}` : false}
          title="No advisors yet"
          body="Advisors appear here when they register and confirm their email. Press “Invite agent” to bring one in."
        />
      )}
      <Pagination base="/admin/agents" params={{ role: role === "agent" ? undefined : role, q: q || undefined, zoho: zohoOnly ? "missing" : undefined, unconfirmed: unconfirmedOnly ? "1" : undefined, client: clientOnly ? "1" : undefined, sold: soldOnly ? "1" : undefined }} page={page} total={count ?? 0} noun={["person", "people"]} />
      <Tour name="admin.agents" />
    </>
  );
}
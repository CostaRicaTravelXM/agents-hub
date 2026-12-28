import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { Inbox, MessageSquareText, MessagesSquare, Plus, Settings2 } from "lucide-react";
import { advisorWithoutName, can, requirePermission } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { countEmailsToAssign, countFollowUps, listQuotesForStaff, type QuoteFilter } from "@/lib/hub/quotes";
import { closeSummary, followUpDue } from "@/lib/hub/quote-closing";
import { costaRicaWhen } from "@/lib/hub/quote-held";
import { releaseDueQuotes } from "@/lib/hub/quote-hold";
import { waitingFor } from "@/lib/hub/quote-timeline";
import { hubToday } from "@/lib/hub/today";
import { getQuoteBoard } from "@/lib/hub/quote-board";
import { TEAM_STAGES, isQuoteStatus, isTeamStage, travelersLabel, tripDates } from "@/lib/hub/quote-stages";
import { zohoConfigured } from "@/lib/zoho/client";
import { RowLink } from "@/components/admin/row-link";
import { ListEmpty } from "@/components/admin/list-empty";
import { AdminHeader, Table, Td, Th } from "@/components/admin/ui";
import { Tour } from "@/components/shell/tour";
import { StageBadge } from "@/components/quotes/quote-bits";
import { PAGE_SIZE, Pagination, SearchBox, pageFrom, pageRange, searchTerm } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/surface";
import { cn, formatDate } from "@/lib/utils";
import { OwnerFilter } from "@/components/quotes/staff-desk";
import { QuotesBoard } from "@/components/quotes/quotes-board";
import { KeepFresh, StaffSwitch } from "@/components/quotes/staff-switch";
import { getStaffPrefs, listQuoteTeam } from "@/lib/hub/quote-desk-queries";

export const metadata: Metadata = { title: "Quotes" };

const FILTERS: { key: QuoteFilter; label: string }[] = [
  { key: "open", label: "In progress" },
  { key: "unanswered", label: "Waiting for us" },
  { key: "expiring", label: "Expiring" },
  { key: "payments", label: "Payments due" },
  { key: "follow_up", label: "Follow up today" },
  { key: "not_in_crm", label: "Not in Zoho" },
  { key: "shut", label: "Closed" },
  { key: "closed", label: "Finished" },
  { key: "all", label: "All" },
];

/** The title, the two ways of seeing the requests, and what else belongs to Quotes. */
function Header({ view, canAnswer, emails, children }: { view: "board" | "list"; canAnswer: boolean; emails: number | null; children?: React.ReactNode }) {
  return (
    <>
      <AdminHeader
        title="Quotes"
        description="Open a request to answer it. The advisor is told in the Hub and by email."
        actions={
          <>
            {emails !== null ? (
              <Button asChild variant="secondary">
                <Link href="/admin/quotes/emails">
                  <Inbox aria-hidden /> Emails to assign{emails ? <span className="tabular-nums">({emails})</span> : null}
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="secondary">
              <Link href="/admin/quotes/saved-replies">
                <MessageSquareText aria-hidden /> Saved replies
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href="/admin/quotes/daily-email">
                <Settings2 aria-hidden /> Settings
              </Link>
            </Button>
            {canAnswer ? (
              <Button asChild>
                <Link href="/admin/quotes/new">
                  <Plus aria-hidden /> New request for an advisor
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <StaffSwitch pref="quotes_view" value={view} to="/admin/quotes" />
        {children}
      </div>
    </>
  );
}

export default async function AdminQuotesPage({ searchParams }: PageProps<"/admin/quotes">) {
  const viewer = await requirePermission("quotes");
  after(releaseDueQuotes);
  const canAnswer = can(viewer, "quotes", "update");
  const nameless = advisorWithoutName(viewer);
  const [sp, prefs, emails] = await Promise.all([searchParams, getStaffPrefs(viewer.id), countEmailsToAssign()]);
  // The board is the page itself; a search, a filter or "See all in the list" is always the list.
  if (prefs.quotes_view === "board" && !["view", "q", "show", "owner", "stage", "page"].some((k) => sp[k])) {
    const mine = prefs.quotes_scope === "mine";
    const columns = await getQuoteBoard(viewer.id, mine, nameless);
    return (
      <>
        <KeepFresh />
        <Header view="board" canAnswer={canAnswer} emails={emails}>
          <StaffSwitch pref="quotes_scope" value={prefs.quotes_scope} />
          {mine ? <p className="text-[15px] text-muted max-md:hidden">Yours first, then the ones nobody has taken yet.</p> : null}
        </Header>
        <QuotesBoard columns={columns} canMove={canAnswer} listHref={`/admin/quotes?view=list${mine ? "&owner=mine" : ""}&stage=`} />
        <Tour name="admin.quotes" />
      </>
    );
  }
  const q = searchTerm(sp.q);
  // A search looks through every request unless a view was chosen on purpose.
  const filter = FILTERS.find((f) => f.key === sp.show)?.key ?? (q ? "all" : "open");
  const page = pageFrom(sp.page);
  const [from, to] = pageRange(page);
  const { team } = await listQuoteTeam();
  const stage = typeof sp.stage === "string" && isTeamStage(sp.stage) ? sp.stage : null;
  // "Mine", with or without those nobody owns, "Nobody yet", or one person from the team. Anything else in the address is ignored.
  const ownerParam = typeof sp.owner === "string" ? sp.owner : "";
  const owner = ["me", "mine", "none"].includes(ownerParam) || team.some((t) => t.id === ownerParam) ? ownerParam : "";
  const [{ rows, total }, followUps] = await Promise.all([listQuotesForStaff({ filter, q, from, to, stage, owner: owner === "me" ? viewer.id : owner === "mine" ? { mine: viewer.id } : owner || null }), countFollowUps()]);
  const today = hubToday();
  const zoho = zohoConfigured();
  // For someone whose Quotes opens as a board, the list says so in the address, or its last filter taken off would jump to the board.
  const view = prefs.quotes_view === "board" ? "list" : undefined;
  const params = { view, show: filter === "open" && !q ? undefined : filter, q: q || undefined, owner: owner || undefined, stage: stage ?? undefined };
  const ownerOf = (r: { owner_id: string | null; owner_name: string | null }) => (r.owner_id ? (r.owner_id === viewer.id ? "You" : r.owner_name || "A team member") : null);
  type Row = (typeof rows)[number];
  /** The same rule as the "Waiting for us" view: an answer that waits its few minutes is an answer. */
  const unanswered = (r: Row) => Boolean(r.staff_unread && !r.held_count);
  const advisorOf = (r: Row) => r.advisor_name || r.advisor_email || nameless;
  /** How a closed request was closed: "Not now · follow up on March 3, 2027", "Lost · Price". Led by "Follow up today" once that date has come. */
  const closedAs = (r: Row) => {
    const c = { status: r.status ?? "", close_kind: r.close_kind, close_reason: r.close_reason, close_note: r.close_note, follow_up_on: r.follow_up_on };
    const text = closeSummary(c);
    return text ? { text, due: followUpDue(c, today) } : null;
  };
  /**
   * What the team did and has not left yet comes first; then "Waiting for us ·
   * 2 days": the advisor acted last and nobody has answered. Opening the
   * request does not clear it.
   */
  const lines = (r: Row) => {
    const wait = unanswered(r) && isQuoteStatus(r.status ?? "") ? waitingFor({ status: r.status!, staffUnread: true, waitingSince: r.waiting_since, sentAt: null }) : null;
    return (
      <>
        {r.held_count ? <span data-held className="mt-0.5 block text-[15px] font-semibold text-ink">Waiting to be sent</span> : null}
        {r.scheduled_for ? <span data-planned className="mt-0.5 block text-[15px] text-body">Planned for {costaRicaWhen(r.scheduled_for)}</span> : null}
        {r.quoting_since && r.quoting_note ? <span data-quoting-note className="mt-0.5 line-clamp-2 block text-[15px] break-words whitespace-normal text-body">Note: {r.quoting_note}</span> : null}
        {wait ? <span className={cn("mt-0.5 block text-[15px] font-semibold", wait.tone === "danger" ? "text-danger" : "text-ink")}>{wait.text}</span> : null}
      </>
    );
  };
  /** Where the request stands in Zoho, in the same words on the table and on the phone cards. */
  const crmCell = (r: Row) =>
    r.zoho_deal_id ? (
      (r.zoho_deal_number ?? "Created")
    ) : !zoho ? (
      <span className="text-muted">Not connected</span>
    ) : r.crm_sync_error ? (
      <span className="font-semibold text-danger">Not sent</span>
    ) : (
      <span className="text-muted">Sending</span>
    );

  return (
    <>
      <Header view="list" canAnswer={canAnswer} emails={emails} />

      <div className="mb-5 flex flex-col gap-3">
        <SearchBox action="/admin/quotes" value={q} label="Search quotes" placeholder="Trip, advisor, agency, email or Booking number" keep={{ view, show: sp.show ? filter : undefined, owner: owner || undefined }} />
        <nav aria-label="Show" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Link
              key={f.key}
              href={`/admin/quotes?show=${f.key}${q ? `&q=${encodeURIComponent(q)}` : ""}${owner ? `&owner=${owner}` : ""}`}
              aria-current={f.key === filter ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center rounded-pill px-4 font-ui text-[15px] font-semibold whitespace-nowrap transition-colors duration-120 ease-standard",
                f.key === filter ? "bg-ink text-white" : "bg-sunken text-ink hover:bg-control",
              )}
            >
              {f.label}
              {f.key === "follow_up" && followUps ? <span className="ml-1.5 tabular-nums">({followUps})</span> : null}
            </Link>
          ))}
        </nav>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-2">
        <OwnerFilter value={owner} team={team} />
        {stage ? (
          <p className="text-[15px] text-body">
            Only {TEAM_STAGES[stage].label}.{" "}
            <Link href={`/admin/quotes?view=list${owner ? `&owner=${owner}` : ""}`} className="xm-link inline-flex min-h-11 items-center font-semibold">
              Show every stage
            </Link>
          </p>
        ) : null}
      </div>

      {rows.length ? (
        <>
          {/* Below 1280px the table would scroll sideways: each request is a row of the same facts, stacked on a phone. */}
          <ul className="divide-y divide-line rounded-lg bg-card shadow-card xl:hidden">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/admin/quotes/${r.id}`} className="flex flex-col items-start gap-3 p-4 transition-colors duration-120 hover:bg-page sm:flex-row sm:items-center sm:gap-5 sm:px-5">
                  <span className="w-full min-w-0 sm:w-auto sm:flex-1">
                    <span className="flex items-baseline gap-2">
                      {unanswered(r) ? <span aria-hidden className="size-2.5 shrink-0 -translate-y-px rounded-pill bg-primary" /> : null}
                      <span className={cn("line-clamp-2 font-ui text-[16px] leading-snug break-words text-ink", unanswered(r) ? "font-bold" : "font-semibold")}>{r.title}</span>
                      {unanswered(r) ? <span className="sr-only">(waiting for an answer)</span> : null}
                    </span>
                    <span className="mt-1 block truncate text-[15px] text-body">{[advisorOf(r), r.advisor_company].filter(Boolean).join(", ")}</span>
                    <span className="mt-0.5 block text-[15px] text-muted tabular-nums">
                      {tripDates(r.start_date, r.end_date, r.flexible_dates ?? false)} · {travelersLabel(r.adults ?? 1, r.children ?? 0)}
                    </span>
                    <span data-owner-cell className={cn("mt-0.5 block text-[15px]", ownerOf(r) ? "text-body" : "font-semibold text-ink")}>{ownerOf(r) ? `Owner: ${ownerOf(r)}` : "Nobody yet"}</span>
                    {lines(r)}
                    {closedAs(r) ? <span className={cn("mt-0.5 block text-[15px]", closedAs(r)!.due ? "font-semibold text-ink" : "text-body")}>{closedAs(r)!.due ? "Follow up today · " : ""}{closedAs(r)!.text}</span> : null}
                  </span>
                  <span className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:w-auto sm:shrink-0 sm:flex-col sm:items-end">
                    <StageBadge status={r.quoting_since ? "quoting" : (r.status ?? "request")} />
                    <span className="text-[15px] text-muted tabular-nums">
                      {crmCell(r)}
                      {r.last_activity_at ? <> · {formatDate(r.last_activity_at, { month: "short", day: "numeric" })}</> : null}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          <Table className="hidden xl:block">
            <thead>
              <tr>
                <Th className="pl-5">Request and advisor</Th>
                <Th>Trip</Th>
                <Th>Owner</Th>
                <Th>Stage</Th>
                <Th>Zoho CRM</Th>
                <Th className="pr-5 text-right">Updated</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <RowLink key={r.id} href={`/admin/quotes/${r.id}`}>
                  <Td className="w-full max-w-0 pl-5">
                    <Link href={`/admin/quotes/${r.id}`} className={cn("flex items-baseline gap-2 font-ui text-[15px] text-ink hover:text-link", unanswered(r) ? "font-bold" : "font-semibold")}>
                      {unanswered(r) ? <span aria-hidden className="size-2.5 shrink-0 -translate-y-px rounded-pill bg-primary" /> : null}
                      <span className="line-clamp-1 break-all">{r.title}</span>
                      {unanswered(r) ? <span className="sr-only">(waiting for an answer)</span> : null}
                    </Link>
                    {/* One line, cut with an ellipsis when it is long; the full names are on the request's page. */}
                    <span className="mt-0.5 block truncate">
                      <span className="text-ink">{advisorOf(r)}</span>
                      {r.advisor_company ? <span className="text-muted">, {r.advisor_company}</span> : null}
                    </span>
                    {lines(r)}
                    {closedAs(r) ? <span className={cn("mt-0.5 block truncate text-[15px]", closedAs(r)!.due ? "font-semibold text-ink" : "text-body")}>{closedAs(r)!.due ? "Follow up today · " : ""}{closedAs(r)!.text}</span> : null}
                  </Td>
                  <Td className="whitespace-nowrap tabular-nums">
                    <span className="block">{tripDates(r.start_date, r.end_date, r.flexible_dates ?? false)}</span>
                    <span className="block text-muted">{travelersLabel(r.adults ?? 1, r.children ?? 0)}</span>
                  </Td>
                  <Td className="max-w-[160px]">
                    <span data-owner-cell className={cn("block truncate", ownerOf(r) ? "text-ink" : "text-muted")}>{ownerOf(r) ?? "Nobody yet"}</span>
                  </Td>
                  <Td>
                    <StageBadge status={r.quoting_since ? "quoting" : (r.status ?? "request")} />
                  </Td>
                  <Td className="whitespace-nowrap tabular-nums">{crmCell(r)}</Td>
                  <Td className="pr-5 text-right whitespace-nowrap tabular-nums">{r.last_activity_at ? formatDate(r.last_activity_at, { month: "short", day: "numeric" }) : ""}</Td>
                </RowLink>
              ))}
            </tbody>
          </Table>
          <Pagination base="/admin/quotes" params={params} page={page} total={total} size={PAGE_SIZE} noun={["request", "requests"]} />
        </>
      ) : q || owner || stage ? (
        <ListEmpty clear={view ? "/admin/quotes?view=list" : "/admin/quotes"} />
      ) : (
        <EmptyState
          icon={<MessagesSquare />}
          title={filter === "open" ? "No requests yet" : "Nothing here"}
          body={filter === "unanswered" ? "Every advisor has an answer. A request shows here when the advisor wrote or acted last, until someone replies, sends the quote or changes the stage." : filter === "follow_up" ? "Nothing to follow up today. A request closed as “Not now” shows here from its follow-up date on." : filter === "expiring" ? "No quote is about to expire. A quote shows here when its valid-until date is within 3 days or has passed without being renewed." : filter === "payments" ? "No payment is due. A deposit or balance shows here when its due date is within 3 days or has passed and it is not marked received." : filter === "open" ? "When an advisor asks for a quote, it shows here and you get a notification." : "No requests in this view."}
          action={
            filter === "open" && canAnswer ? (
              <Button asChild>
                <Link href="/admin/quotes/new">
                  <Plus aria-hidden /> New request for an advisor
                </Link>
              </Button>
            ) : undefined
          }
        />
      )}
      <Tour name="admin.quotes" />
    </>
  );
}

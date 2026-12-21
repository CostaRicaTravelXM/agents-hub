import type { Metadata } from "next";
import Link from "next/link";
import { MessagesSquare } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { listQuotesForStaff, type QuoteFilter } from "@/lib/hub/quotes";
import { travelersLabel, tripDates } from "@/lib/hub/quote-stages";
import { zohoConfigured } from "@/lib/zoho/client";
import { RowLink } from "@/components/admin/row-link";
import { AdminHeader, Table, Td, Th } from "@/components/admin/ui";
import { StageBadge } from "@/components/quotes/quote-bits";
import { PAGE_SIZE, Pagination, SearchBox, pageFrom, pageRange, searchTerm } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/surface";
import { cn, formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Quotes" };

const FILTERS: { key: QuoteFilter; label: string }[] = [
  { key: "open", label: "In progress" },
  { key: "unanswered", label: "Waiting for us" },
  { key: "not_in_crm", label: "Not in Zoho" },
  { key: "closed", label: "Finished" },
  { key: "all", label: "All" },
];

export default async function AdminQuotesPage({ searchParams }: PageProps<"/admin/quotes">) {
  await requirePermission("quotes");
  const sp = await searchParams;
  const q = searchTerm(sp.q);
  // A search looks through every request unless a view was chosen on purpose.
  const filter = FILTERS.find((f) => f.key === sp.show)?.key ?? (q ? "all" : "open");
  const page = pageFrom(sp.page);
  const [from, to] = pageRange(page);
  const { rows, total } = await listQuotesForStaff({ filter, q, from, to });
  const zoho = zohoConfigured();
  const params = { show: filter === "open" && !q ? undefined : filter, q: q || undefined };
  type Row = (typeof rows)[number];
  const advisorOf = (r: Row) => r.advisor_name || r.advisor_email || "Deleted account";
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
      <div className="lg:pr-16">
        <AdminHeader title="Quotes" description="Requests from advisors. Open one to answer: the advisor is told in the Hub and by email, and the Booking in Zoho CRM follows the stage." />
      </div>

      <div className="mb-5 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <SearchBox action="/admin/quotes" value={q} label="Search quotes" placeholder="Trip, advisor, agency, email or Booking number" keep={{ show: sp.show ? filter : undefined }} className="xl:min-w-0 xl:flex-1" />
        <nav aria-label="Show" className="flex flex-wrap gap-2 xl:shrink-0">
          {FILTERS.map((f) => (
            <Link
              key={f.key}
              href={`/admin/quotes?show=${f.key}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
              aria-current={f.key === filter ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center rounded-pill px-4 font-ui text-[15px] font-semibold whitespace-nowrap transition-colors duration-120 ease-standard",
                f.key === filter ? "bg-ink text-white" : "bg-sunken text-ink hover:bg-control",
              )}
            >
              {f.label}
            </Link>
          ))}
        </nav>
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
                      {r.staff_unread ? <span aria-hidden className="size-2.5 shrink-0 -translate-y-px rounded-pill bg-primary" /> : null}
                      <span className={cn("line-clamp-2 font-ui text-[16px] leading-snug break-words text-ink", r.staff_unread ? "font-bold" : "font-semibold")}>{r.title}</span>
                      {r.staff_unread ? <span className="sr-only">(waiting for an answer)</span> : null}
                    </span>
                    <span className="mt-1 block truncate text-[15px] text-body">{[advisorOf(r), r.advisor_company].filter(Boolean).join(", ")}</span>
                    <span className="mt-0.5 block text-[15px] text-muted tabular-nums">
                      {tripDates(r.start_date, r.end_date, r.flexible_dates ?? false)} · {travelersLabel(r.adults ?? 1, r.children ?? 0)}
                    </span>
                  </span>
                  <span className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:w-auto sm:shrink-0 sm:flex-col sm:items-end">
                    <StageBadge status={r.status ?? "request"} />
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
                <Th>Stage</Th>
                <Th>Zoho CRM</Th>
                <Th className="pr-5 text-right">Updated</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <RowLink key={r.id} href={`/admin/quotes/${r.id}`}>
                  <Td className="w-full max-w-0 pl-5">
                    <Link href={`/admin/quotes/${r.id}`} className={cn("flex items-baseline gap-2 font-ui text-[15px] text-ink hover:text-link", r.staff_unread ? "font-bold" : "font-semibold")}>
                      {r.staff_unread ? <span aria-hidden className="size-2.5 shrink-0 -translate-y-px rounded-pill bg-primary" /> : null}
                      <span className="line-clamp-1 break-all">{r.title}</span>
                      {r.staff_unread ? <span className="sr-only">(waiting for an answer)</span> : null}
                    </Link>
                    {/* One line, cut with an ellipsis when it is long; the full names are on the request's page. */}
                    <span className="mt-0.5 block truncate">
                      <span className="text-ink">{advisorOf(r)}</span>
                      {r.advisor_company ? <span className="text-muted">, {r.advisor_company}</span> : null}
                    </span>
                  </Td>
                  <Td className="whitespace-nowrap tabular-nums">
                    <span className="block">{tripDates(r.start_date, r.end_date, r.flexible_dates ?? false)}</span>
                    <span className="block text-muted">{travelersLabel(r.adults ?? 1, r.children ?? 0)}</span>
                  </Td>
                  <Td>
                    <StageBadge status={r.status ?? "request"} />
                  </Td>
                  <Td className="whitespace-nowrap tabular-nums">{crmCell(r)}</Td>
                  <Td className="pr-5 text-right whitespace-nowrap tabular-nums">{r.last_activity_at ? formatDate(r.last_activity_at, { month: "short", day: "numeric" }) : ""}</Td>
                </RowLink>
              ))}
            </tbody>
          </Table>
          <Pagination base="/admin/quotes" params={params} page={page} total={total} size={PAGE_SIZE} noun={["request", "requests"]} />
        </>
      ) : (
        <EmptyState
          icon={<MessagesSquare />}
          title={q ? "No request matches" : "Nothing here"}
          body={q ? "Try the advisor's name, their agency, or the Booking number." : filter === "open" ? "When an advisor asks for a quote, it shows here and you get a notification." : "No requests in this view."}
        />
      )}
    </>
  );
}

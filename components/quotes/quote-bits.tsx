import Link from "next/link";
import { ChevronRight, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/surface";
import { QUOTE_STAGES, isQuoteStatus, travelersLabel, tripDates, type QuoteStatus } from "@/lib/hub/quote-stages";
import { cn, formatDate } from "@/lib/utils";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const formatUsd = (n: number | null | undefined) => (n === null || n === undefined ? "" : money.format(n));

/**
 * The stage as a pill. Always one line, centred, and never squeezed by its
 * neighbours: the longest label ("Changes requested") fits a phone as it is.
 * `onSunken` is for grey panels, where the grey pill of a neutral stage would vanish.
 */
export function StageBadge({ status, className, onSunken }: { status: string; className?: string; onSunken?: boolean }) {
  const stage = QUOTE_STAGES[(isQuoteStatus(status) ? status : "request") as QuoteStatus];
  return (
    <Badge tone={stage.tone} className={cn("shrink-0 justify-center text-center leading-none whitespace-nowrap", onSunken && stage.tone === "neutral" && "bg-card", className)}>
      {stage.label}
    </Badge>
  );
}

type Row = {
  id: number;
  title: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  flexible_dates: boolean;
  adults: number;
  children: number;
  zoho_deal_number: string | null;
  last_activity_at: string;
};

/** One request in a list: name, trip in one line, stage, and a dot when something new is waiting. */
export function QuoteRow({ quote, href, unread, who }: { quote: Row; href: string; unread: boolean; who?: string | null }) {
  return (
    // On a phone the stage sits under the trip, so the name keeps the full width; from 640px it sits on the right.
    <Link href={href} className="group flex min-h-[88px] flex-col items-start gap-3 py-4 sm:flex-row sm:items-center sm:gap-4">
      <span className="w-full min-w-0 sm:w-auto sm:flex-1">
        <span className="flex items-baseline gap-2">
          {unread ? <span className="size-2.5 shrink-0 -translate-y-px rounded-pill bg-primary" aria-hidden /> : null}
          <span className={cn("line-clamp-2 font-ui text-[17px] leading-snug break-words text-ink sm:line-clamp-1", unread ? "font-bold" : "font-semibold")}>{quote.title}</span>
          {unread ? <span className="sr-only">(new activity)</span> : null}
        </span>
        <span className="mt-1 block text-[15px] text-muted">
          {[who, tripDates(quote.start_date, quote.end_date, quote.flexible_dates), travelersLabel(quote.adults, quote.children)].filter(Boolean).join(" · ")}
        </span>
        <span className="mt-1 block text-[15px] text-muted tabular-nums">
          {quote.zoho_deal_number ?? `Request #${quote.id}`} · Updated {formatDate(quote.last_activity_at, { month: "short", day: "numeric" })}
        </span>
      </span>
      <StageBadge status={quote.status} />
      <ChevronRight aria-hidden className="hidden size-5 shrink-0 stroke-[2] text-muted transition-[translate] duration-200 ease-standard group-hover:translate-x-0.5 sm:block" />
    </Link>
  );
}

type Details = Row & {
  destination: string;
  budget_per_person: number | null;
  departure_city: string | null;
  purpose: string | null;
  rooms: number | null;
  interests: string | null;
  notes: string | null;
  source_title: string | null;
};

/** The request as the advisor sent it. */
export function QuoteDetails({ quote }: { quote: Details }) {
  const rows: [string, string | null][] = [
    ["Destination", quote.destination],
    ["Dates", tripDates(quote.start_date, quote.end_date, quote.flexible_dates)],
    ["Travelers", travelersLabel(quote.adults, quote.children)],
    ["Rooms", quote.rooms ? String(quote.rooms) : null],
    ["Budget per person", quote.budget_per_person !== null ? formatUsd(quote.budget_per_person) : null],
    ["Leaving from", quote.departure_city],
    ["Occasion", quote.purpose],
    ["Interests", quote.interests],
    ["Requested from", quote.source_title],
  ];
  return (
    <>
      {/* On a phone each answer sits right under its question; from 640px they are two columns on one baseline. */}
      <dl className="grid gap-x-4 gap-y-4 sm:grid-cols-[140px_minmax(0,1fr)] sm:items-baseline sm:gap-y-3">
        {rows
          .filter(([, v]) => v)
          .map(([label, value]) => (
            <div key={label} className="min-w-0 sm:contents">
              <dt className="text-[15px] text-muted">{label}</dt>
              <dd className="mt-0.5 text-[16px] break-words whitespace-pre-line text-ink sm:mt-0">{value}</dd>
            </div>
          ))}
      </dl>
      {quote.notes ? <p className="mt-5 border-t border-line pt-5 text-[16px] leading-relaxed break-words whitespace-pre-line text-body">{quote.notes}</p> : null}
    </>
  );
}

type Proposal = { id: number; version: number; url: string | null; file_path: string | null; file_name: string | null; total_price: number | null; valid_until: string | null; note: string | null; created_at: string };

/** Where a quote opens: the uploaded PDF through the Hub (it checks who is asking), or the link the team pasted. */
export function proposalHref(p: Pick<Proposal, "id" | "url" | "file_path">): string | null {
  return p.file_path ? `/api/hub/quotes/proposals/${p.id}/file` : p.url;
}

/**
 * The quote TravelXM sent: the newest version in full, earlier ones as links.
 * `voice` is who reads it: the advisor ("Your quote") or the team in Admin.
 */
export function ProposalCard({ proposals, footer, voice = "advisor" }: { proposals: Proposal[]; footer?: React.ReactNode; voice?: "advisor" | "staff" }) {
  const [latest, ...older] = proposals;
  if (!latest) return null;
  return (
    <div className="rounded-lg bg-card p-5 shadow-card md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-ui text-[20px] font-semibold text-ink">{voice === "staff" ? "Quote sent to the advisor" : "Your quote"}{latest.version > 1 ? `, version ${latest.version}` : ""}</h2>
        <p className="text-[15px] text-muted">Sent {formatDate(latest.created_at)}</p>
      </div>
      {latest.total_price !== null || latest.valid_until ? (
        <p className="mt-3 text-[16px] text-ink">
          {latest.total_price !== null ? <span className="font-ui text-[26px] leading-none font-bold tabular-nums">{formatUsd(latest.total_price)}</span> : null}
          {latest.total_price !== null ? <span className="ml-2 text-muted">total</span> : null}
          {latest.valid_until ? <span className="block text-[15px] text-muted sm:ml-4 sm:inline">Valid until {formatDate(latest.valid_until)}</span> : null}
        </p>
      ) : null}
      {latest.note ? <p className="mt-3 text-[16px] leading-relaxed break-words whitespace-pre-line text-body">{latest.note}</p> : null}
      {proposalHref(latest) ? (
        <a
          href={proposalHref(latest)!}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-5 inline-flex h-12 items-center gap-2 rounded-pill bg-ink px-6 font-ui text-[16px] font-semibold text-white transition-colors duration-120 ease-standard hover:bg-stone"
        >
          {latest.file_path ? "Open the quote (PDF)" : "Open the quote"} <ExternalLink aria-hidden className="size-5 stroke-[1.75]" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      ) : null}
      {footer ? <div className="mt-6 border-t border-line pt-5">{footer}</div> : null}
      {older.length ? (
        <p className="mt-5 border-t border-line pt-4 text-[15px] text-muted">
          Earlier versions:{" "}
          {older.map((p, i) => (
            <span key={p.id}>
              {i ? ", " : ""}
              {proposalHref(p) ? (
                <a href={proposalHref(p)!} target="_blank" rel="noopener noreferrer" className="xm-link">
                  version {p.version}
                </a>
              ) : (
                `version ${p.version}`
              )}
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

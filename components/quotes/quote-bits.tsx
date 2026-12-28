import Link from "next/link";
import { ChevronRight, CircleCheck, ExternalLink, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/surface";
import { usd } from "@/lib/hub/quote-after";
import { formatDay } from "@/lib/hub/quote-dates";
import { TEAM_STAGES, isTeamStage, quoteRequestDetails, travelersLabel, tripDates } from "@/lib/hub/quote-stages";
import type { ExtraDetails } from "@/lib/hub/quote-details";
import { cn, formatDate } from "@/lib/utils";

/**
 * The stage as a pill. Always one line, centred, and never squeezed by its
 * neighbours: the longest label ("Changes requested") fits a phone as it is.
 * `onSunken` is for grey panels, where the grey pill of a neutral stage would vanish.
 */
export function StageBadge({ status, className, onSunken }: { status: string; className?: string; onSunken?: boolean }) {
  const stage = TEAM_STAGES[isTeamStage(status) ? status : "request"];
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

type Details = Row & ExtraDetails & {
  source_kind?: string | null;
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
  // The same list as the email to the team (quoteRequestDetails), so a new question shows everywhere at once.
  // The notes are long: they go under the list as a paragraph.
  const rows = quoteRequestDetails(quote).filter(([label]) => label !== "Notes");
  return (
    <>
      {/* On a phone each answer sits right under its question; from 640px they are two columns on one baseline. */}
      <dl className="grid gap-x-4 gap-y-4 sm:grid-cols-[140px_minmax(0,1fr)] sm:items-baseline sm:gap-y-3">
        {rows.map(([label, value]) => (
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

type Proposal = { id: number; version: number; url: string | null; file_path: string | null; file_name: string | null; total_price: number | null; valid_until: string | null; note: string | null; created_at: string; /** Where its PDF opens when it is not sent yet, so it has no address of its own. */ href?: string };

/** Where a quote opens: the uploaded PDF through the Hub (it checks who is asking), or the link the team pasted. */
export function proposalHref(p: Pick<Proposal, "id" | "url" | "file_path" | "href">, fileBase = "/api/hub/quotes/proposals"): string | null {
  return p.href ? p.href : p.file_path ? `${fileBase}/${p.id}/file` : p.url;
}

/**
 * The quote TravelXM sent: the newest version in full, earlier ones as links.
 * `voice` is who reads it: the advisor ("Your quote") or the team in Admin.
 * `expired`: the valid-until date of the newest version has passed.
 * `acceptedId`: the version the advisor accepted, which may not be the newest.
 */
export function ProposalCard({
  proposals,
  footer,
  voice = "advisor",
  expired = false,
  acceptedId = null,
  fileBase,
  optionsArea,
  acceptedLabel = null,
  reader,
  pending,
}: {
  proposals: Proposal[];
  footer?: React.ReactNode;
  voice?: "advisor" | "staff";
  /** A person in copy reads it, not the advisor: the advisor's first name ("Dana"), so nothing says "your" or "you". */
  reader?: string;
  expired?: boolean;
  acceptedId?: number | null;
  /** Where an uploaded PDF opens from. The page behind an email link has its own address for it. */
  fileBase?: string;
  /** A version with options: the options themselves, in place of the one "Open the quote" button. */
  optionsArea?: React.ReactNode;
  /** The option the advisor accepted, as "name, total", when the accepted version had options. */
  acceptedLabel?: string | null;
  /** For the team, a quote the advisor does not have yet: "Not sent yet", or when it is planned for. */
  pending?: string;
}) {
  const [latest, ...older] = proposals;
  if (!latest) return null;
  const accepted = acceptedId ? (proposals.find((p) => p.id === acceptedId) ?? null) : null;
  const who = voice === "staff" ? "The advisor" : (reader ?? "You");
  return (
    <div data-tour="quote-answer" className="rounded-lg bg-card p-5 shadow-card md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-ui text-[20px] font-semibold text-ink">{pending ? "New quote" : voice === "staff" ? "Quote sent to the advisor" : reader ? "The quote" : "Your quote"}{latest.version > 1 ? `, version ${latest.version}` : ""}</h2>
        {pending ? <Badge tone="warning">{pending}</Badge> : <p className="text-[15px] text-muted">Sent {formatDate(latest.created_at)}</p>}
      </div>
      {latest.total_price !== null || latest.valid_until ? (
        <p className="mt-3 text-[16px] text-ink">
          {latest.total_price !== null ? <span className="font-ui text-[26px] leading-none font-bold tabular-nums">{usd(latest.total_price)}</span> : null}
          {latest.total_price !== null ? <span className="ml-2 text-muted">total</span> : null}
          {latest.valid_until ? (
            <span className={cn("block text-[15px] sm:inline", latest.total_price !== null && "sm:ml-4", expired ? "font-semibold text-danger" : "text-muted")}>
              {expired ? "Expired on" : "Valid until"} {formatDay(latest.valid_until)}
            </span>
          ) : null}
        </p>
      ) : null}
      {accepted ? (
        <p className="mt-4 flex items-start gap-2.5 rounded-md bg-sunken p-4 text-[16px] text-ink">
          <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-success" />
          <span>
            <strong className="font-semibold">
              {who} accepted version {accepted.version}
              {acceptedLabel ? `: ${acceptedLabel}` : accepted.total_price !== null ? `, ${usd(accepted.total_price)}` : ""}.
            </strong>
            {accepted.id !== latest.id ? (
              <span className="block text-body">
                Version {latest.version} was sent after that and has not been accepted. {voice === "staff" || reader ? "The" : "Your"} acceptance of version {accepted.version} stands; version {accepted.version} is under {voice === "staff" ? "“More”" : "“Earlier versions” below"}.
              </span>
            ) : null}
          </span>
        </p>
      ) : null}
      {expired ? (
        <p role="status" className="mt-4 flex items-start gap-2.5 rounded-md bg-sunken p-4 text-[16px] text-ink">
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-danger" />
          {voice === "staff" ? (
            <span>
              <strong className="font-semibold">This quote has expired.</strong> The advisor cannot accept it until it has a new date.
            </span>
          ) : reader ? (
            <span>
              <strong className="font-semibold">This quote has expired.</strong> {reader} can ask TravelXM to renew it.
            </span>
          ) : (
            <span>
              <strong className="font-semibold">This quote has expired. Ask us to renew it.</strong>{" "}
              <a href="#quote-message" className="xm-link font-semibold">
                Write to our team
              </a>{" "}
              and we will give it a new date.
            </span>
          )}
        </p>
      ) : null}
      {latest.note ? <p className="mt-3 text-[16px] leading-relaxed break-words whitespace-pre-line text-body">{latest.note}</p> : null}
      {optionsArea ? <div className="mt-5">{optionsArea}</div> : null}
      {!optionsArea && proposalHref(latest, fileBase) ? (
        <a
          href={proposalHref(latest, fileBase)!}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-5 inline-flex h-12 items-center gap-2 rounded-pill bg-ink px-6 font-ui text-[16px] font-semibold text-white transition-colors duration-120 ease-standard hover:bg-stone"
        >
          {latest.file_path ? "Open the quote (PDF)" : "Open the quote"} <ExternalLink aria-hidden className="size-5 stroke-[1.75]" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      ) : null}
      {footer ? <div className="mt-6 border-t border-line pt-5">{footer}</div> : null}
      {older.length && voice !== "staff" ? (
        <p className="mt-5 border-t border-line pt-4 text-[15px] text-muted">
          Earlier versions:{" "}
          {older.map((p, i) => (
            <span key={p.id}>
              {i ? ", " : ""}
              {proposalHref(p, fileBase) ? (
                <a href={proposalHref(p, fileBase)!} target="_blank" rel="noopener noreferrer" className="xm-link">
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

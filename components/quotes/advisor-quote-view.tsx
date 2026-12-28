import Link from "next/link";
import { Ban, CalendarX, Hourglass, PartyPopper, Pointer } from "lucide-react";
import { AdvisorActions, ReopenQuote } from "@/components/quotes/advisor-actions";
import { AfterSteps } from "@/components/quotes/after-steps";
import { CancellationPolicyFooter } from "@/components/quotes/cancellation-policy";
import { QuoteColleagues, type ColleagueRow } from "@/components/quotes/colleagues";
import { ProposalCard, QuoteDetails, StageBadge } from "@/components/quotes/quote-bits";
import { QuoteOptions } from "@/components/quotes/quote-options";
import { QuoteSection, QuoteSteps, whoseTurn } from "@/components/quotes/quote-steps";
import { TripMobile } from "@/components/quotes/trip-mobile";
import { QuoteThread } from "@/components/quotes/thread";
import type { CancellationPolicy } from "@/lib/hub/cancellation-policy";
import { hasAfterStage } from "@/lib/hub/quote-after";
import { advisorClosedLine, canReopen } from "@/lib/hub/quote-closing";
import { isQuoteExpired } from "@/lib/hub/quote-dates";
import type { QuoteExtras } from "@/lib/hub/quote-extras";
import { optionsView } from "@/lib/hub/quote-options";
import { QUOTE_STAGES, advisorActions, advisorStage, isOpen } from "@/lib/hub/quote-stages";
import { quoteRef, type Quote, type QuoteMessage, type QuoteProposal } from "@/lib/hub/quotes";
import { hubToday } from "@/lib/hub/today";
import { cn } from "@/lib/utils";

/**
 * A quote request as the advisor reads it. Their own page draws it, and so does
 * "See it as the advisor" in Admin with `readOnly`: the same words and cards,
 * with nothing that can be pressed to answer.
 */
export function AdvisorQuoteView({
  quote,
  messages,
  proposals,
  options,
  after,
  colleagues,
  policy,
  advisorName,
  restoreDraft,
  readOnly = false,
}: {
  quote: Quote;
  messages: QuoteMessage[];
  proposals: (QuoteProposal & { href?: string })[];
  colleagues: ColleagueRow[];
  policy: CancellationPolicy | null;
  advisorName: string;
  restoreDraft?: boolean;
  readOnly?: boolean;
} & QuoteExtras) {
  const id = quote.id;
  const hasProposal = proposals.length > 0;
  const view = optionsView(proposals, options, quote.accepted_option_id);
  // Zoho can say "Quoted" before a quote was sent from the Hub: the advisor is then shown the
  // request as still being prepared, with nothing to accept.
  const status = advisorStage(quote.status, hasProposal);
  const open = isOpen(status);
  // Past its valid-until date everywhere on Earth: it can be read, changed or cancelled, not accepted.
  const expired = status === "quoted" && isQuoteExpired(proposals[0]?.valid_until);
  const turn = expired ? "expired" : whoseTurn(status);
  const can = advisorActions(quote.status, { hasProposal, expired });
  // Seen by the team, the buttons are drawn and dead: `inert` takes no press and no keyboard.
  const shown = (what: React.ReactNode) => (readOnly ? <div inert className="opacity-60">{what}</div> : what);
  const actions = can.accept || can.requestChanges || can.cancel ? shown(<AdvisorActions quoteId={id} can={can} proposalId={proposals[0]?.id} hasOptions={view.latest.length > 0} policy={policy} />) : null;
  const TurnIcon = turn === "expired" ? CalendarX : turn === "you" ? Pointer : status === "lost" || status === "cancelled" ? Ban : turn === "done" ? PartyPopper : Hourglass;
  const proposalCard = (optionsArea?: React.ReactNode) => <ProposalCard proposals={proposals} footer={actions} expired={expired} acceptedId={quote.accepted_proposal_id} acceptedLabel={view.acceptedLabel} optionsArea={optionsArea} />;
  // Once accepted, what comes next is read before the quote that is settled.
  const accepted = hasAfterStage(status);

  return (
    <>
      <header className="lg:pr-16">
        <p className="text-[15px] text-muted">{quoteRef(quote)}</p>
        <h1 className="xm-title mt-1 break-words">{quote.title}</h1>
      </header>

      <div className="mt-6 space-y-6">
        {/* One card for where it stands: the steps, and whose move it is with what happens next. */}
        <QuoteSteps status={status}>
          <div className={cn("flex items-start gap-4 rounded-md p-4 md:p-5", turn === "you" ? "bg-ink text-white" : "bg-sunken text-ink")}>
            <span className={cn("grid size-11 shrink-0 place-items-center rounded-pill", turn === "you" ? "bg-white/15" : "bg-card")}>
              <TurnIcon aria-hidden className="size-5 stroke-[1.75]" />
            </span>
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-ui text-[18px] font-semibold">
                {turn === "expired" ? "This quote has expired" : turn === "you" ? "Your turn" : turn === "done" ? QUOTE_STAGES[status].label : "With our team"}
                {/* When the heading is already the stage's name, a pill would say it twice. */}
                {turn === "travelxm" ? <StageBadge status={status} onSunken /> : null}
              </p>
              <p className={cn("mt-1 text-[16px]", turn === "you" ? "text-white/85" : "text-body")}>{turn === "expired" ? "Ask us to renew it: write to our team below. You can also ask for changes." : QUOTE_STAGES[status].next}</p>
            </div>
          </div>
        </QuoteSteps>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
          {/* A quote with options takes the full width, so they stand side by side on a desktop. */}
          {view.latest.length ? (
            <div className={cn("min-w-0 xl:col-span-2", accepted && "order-1 xl:order-none")}>
              {proposalCard(<QuoteOptions quoteId={id} proposalId={proposals[0].id} options={view.latest} shared={view.shared} acceptedId={quote.accepted_option_id} choose={can.accept ? (readOnly ? "look" : "hub") : undefined} />)}
            </div>
          ) : null}
          <div className="min-w-0 space-y-6">
            {accepted ? (
              <QuoteSection id="after-you-accept" title="After you accept" description="The next steps for this trip, with their dates.">
                <AfterSteps after={after} today={hubToday()} />
                <div className="mt-6 border-t border-line pt-6">{shown(<TripMobile quoteId={id} mobile={quote.trip_mobile} />)}</div>
              </QuoteSection>
            ) : null}

            {view.latest.length ? null : hasProposal ? (
              proposalCard()
            ) : (
              <QuoteSection tour="quote-answer" id="your-quote" title={open ? "Your quote is being prepared" : "Your quote"} description={open ? "You get an email, and a notification here, as soon as it is ready." : undefined}>
                {actions ?? <p className="text-[16px] text-muted">No quote was sent for this request.</p>}
              </QuoteSection>
            )}

            <QuoteSection tour="quote-conversation" id="conversation" title="Conversation" description="Questions or details to add? Write to our team here.">
              <QuoteThread quoteId={id} messages={messages} side="advisor" advisorName={advisorName} canWrite={open && !readOnly} restoreDraft={restoreDraft} />
              {open ? null : (
                <div className="mt-6">
                  <p className="text-[16px] text-body">
                    {canReopen(status) ? `${advisorClosedLine(quote)} If your client is ready again, ask again here: our team picks it up with everything already written.` : "This request is closed."}
                  </p>
                  {canReopen(status) ? <div className="mt-4">{shown(<ReopenQuote quoteId={id} />)}</div> : null}
                  {readOnly ? null : (
                    <p className="mt-4 text-[16px] text-muted">
                      For a different trip,{" "}
                      <Link href="/quotes/new" className="xm-link">
                        send a new request
                      </Link>
                      .
                    </p>
                  )}
                </div>
              )}
            </QuoteSection>
          </div>

          <div className="min-w-0 space-y-6">
            <QuoteSection id="request" title="Your request" description="What you asked us for.">
              <QuoteDetails quote={quote} />
              {quote.trip_mobile && !accepted ? <div className="mt-5 border-t border-line pt-5">{shown(<TripMobile quoteId={id} mobile={quote.trip_mobile} />)}</div> : null}
            </QuoteSection>
            <QuoteSection tour="quote-copy" id="in-copy" title="Keep a colleague in the loop" description="An assistant, the agency owner, a sales rep: up to 5 people.">
              <QuoteColleagues quoteId={id} people={colleagues} side="advisor" canEdit={!readOnly} open={isOpen(quote.status)} />
            </QuoteSection>
          </div>
        </div>
      </div>
      <CancellationPolicyFooter policy={policy} />
    </>
  );
}

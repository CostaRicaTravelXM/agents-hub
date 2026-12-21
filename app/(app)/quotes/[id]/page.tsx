import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { Ban, ChevronLeft, CircleCheck, Hourglass, PartyPopper, Pointer } from "lucide-react";
import { requireCompletedProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getQuoteThread, quoteRef } from "@/lib/hub/quotes";
import { refreshQuoteFromCrm } from "@/lib/hub/quote-sync";
import { QUOTE_STAGES, advisorActions, isOpen, isQuoteStatus } from "@/lib/hub/quote-stages";
import { Page } from "@/components/shell/app-shell";
import { AdvisorActions } from "@/components/quotes/advisor-actions";
import { ProposalCard, QuoteDetails, StageBadge } from "@/components/quotes/quote-bits";
import { QuoteSection, QuoteSteps, whoseTurn } from "@/components/quotes/quote-steps";
import { QuoteThread } from "@/components/quotes/thread";

export const metadata: Metadata = { title: "Quote request" };

export default async function QuotePage({ params, searchParams }: PageProps<"/quotes/[id]">) {
  const { id: raw } = await params;
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const viewer = await requireCompletedProfile(`/quotes/${id}`);
  const thread = await getQuoteThread(id);
  // The team reads requests in Admin; this page is the advisor's own.
  if (!thread || thread.quote.agent_id !== viewer.id || !isQuoteStatus(thread.quote.status)) notFound();
  const { quote, messages, proposals } = thread;
  const status = quote.status;
  const sent = (await searchParams).sent === "1";
  const turn = whoseTurn(status);
  const can = advisorActions(status);
  const hasActions = can.accept || can.requestChanges || can.cancel;
  const actions = hasActions ? <AdvisorActions quoteId={id} status={status} /> : null;
  const TurnIcon = turn === "you" ? Pointer : status === "lost" || status === "cancelled" ? Ban : turn === "done" ? PartyPopper : Hourglass;

  if (quote.agent_unread) {
    const supabase = await createClient();
    await supabase.rpc("hub_quote_mark_read", { p_quote: id });
  }
  // A stage the team changed in Zoho shows on the next visit, and in the bell.
  after(() => refreshQuoteFromCrm(id));

  return (
    <Page className="max-w-[1120px]">
      <Link href="/quotes" className="mb-4 inline-flex min-h-11 items-center gap-1 font-ui text-[16px] font-semibold text-link hover:text-link-hover">
        <ChevronLeft aria-hidden className="size-5 stroke-[2]" /> Quotes
      </Link>

      {sent ? (
        <p role="status" className="mb-6 flex items-start gap-3 rounded-md bg-sunken p-4 text-[16px] text-ink">
          <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-success" />
          <span>Your request is with our team. We answer here and email you each time there is news.</span>
        </p>
      ) : null}

      <header className="lg:pr-16">
        <p className="text-[15px] text-muted">{quoteRef(quote)}</p>
        <h1 className="xm-title mt-1 break-words">{quote.title}</h1>
      </header>

      <div className="mt-6 space-y-6">
        <QuoteSteps status={status} />

        {/* The one thing to know right now: whose move it is and what happens next. */}
        <div className={`flex items-start gap-4 rounded-lg p-5 md:p-6 ${turn === "you" ? "bg-ink text-white" : "bg-sunken text-ink"}`}>
          <span className={`grid size-11 shrink-0 place-items-center rounded-pill ${turn === "you" ? "bg-white/15" : "bg-card"}`}>
            <TurnIcon aria-hidden className="size-5 stroke-[1.75]" />
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-ui text-[18px] font-semibold">
              {turn === "you" ? "Your turn" : turn === "done" ? QUOTE_STAGES[status].label : "With our team"}
              {/* When the heading is already the stage's name, a pill would say it twice. */}
              {turn === "travelxm" ? <StageBadge status={status} onSunken /> : null}
            </p>
            <p className={`mt-1 text-[16px] ${turn === "you" ? "text-white/85" : "text-body"}`}>{QUOTE_STAGES[status].next}</p>
          </div>
        </div>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
          <div className="min-w-0 space-y-6">
            {proposals.length ? (
              <ProposalCard proposals={proposals} footer={actions} />
            ) : (
              <QuoteSection id="your-quote" title="Your quote" description={isOpen(status) ? "Our team is preparing it. You get an email, and a notification here, as soon as it is ready." : undefined}>
                {actions ?? <p className="text-[16px] text-muted">No quote was sent for this request.</p>}
              </QuoteSection>
            )}

            <QuoteSection id="conversation" title="Conversation" description="Questions or details to add? Write to our team here.">
              <QuoteThread quoteId={id} messages={messages} side="advisor" advisorName={viewer.profile.full_name || "You"} canWrite={isOpen(status)} />
              {isOpen(status) ? null : (
                <p className="mt-6 text-[16px] text-muted">
                  This request is closed.{" "}
                  <Link href="/quotes/new" className="xm-link">
                    Send a new one
                  </Link>{" "}
                  whenever you need.
                </p>
              )}
            </QuoteSection>
          </div>

          <QuoteSection id="request" title="Your request" description="What you asked us for.">
            <QuoteDetails quote={quote} />
          </QuoteSection>
        </div>
      </div>
    </Page>
  );
}

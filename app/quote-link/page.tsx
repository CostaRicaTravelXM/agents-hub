import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Ban, CalendarX, Eye, Hourglass, PartyPopper, Pointer, UserRoundX } from "lucide-react";
import { getViewer } from "@/lib/auth";
import { switchAccountForLink } from "@/app/actions/quote-link";
import { currentLink, getLinkThread } from "@/lib/hub/quote-link";
import { LINK_COOKIE_OLD, linkOutcome, maskEmail } from "@/lib/hub/quote-link-token";
import { advisorFirstName } from "@/lib/hub/quote-colleagues";
import { stopPath } from "@/lib/hub/quote-colleague-email";
import { createServiceClient } from "@/lib/supabase/server";
import { quoteRef } from "@/lib/hub/quotes";
import { formatDay, isQuoteExpired } from "@/lib/hub/quote-dates";
import { QUOTE_STAGES, advisorActions, advisorStage, isOpen, isQuoteStatus } from "@/lib/hub/quote-stages";
import { ActionForm } from "@/components/action-form";
import { BrandLink } from "@/components/brand";
import { FreshLinkForm, LinkActions } from "@/components/quote-link/link-actions";
import { ProposalCard, QuoteDetails, StageBadge } from "@/components/quotes/quote-bits";
import { QuoteSection, QuoteSteps, whoseTurn } from "@/components/quotes/quote-steps";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/utils";
import { AfterSteps } from "@/components/quotes/after-steps";
import { QuoteOptions } from "@/components/quotes/quote-options";
import { hasAfterStage } from "@/lib/hub/quote-after";
import { getQuoteExtras } from "@/lib/hub/quote-extras";
import { optionsView } from "@/lib/hub/quote-options";
import { hubToday } from "@/lib/hub/today";

// Never in a search engine, never cached, and no address passed on to a site opened from here
// (proxy.ts sends the same as headers).
export const metadata: Metadata = { title: "Your quote", robots: { index: false, follow: false, nocache: true, noarchive: true }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

function Frame({ children, narrow }: { children: React.ReactNode; narrow?: boolean }) {
  return (
    <div className="min-h-dvh bg-page">
      <header className="xm-container flex h-20 items-center justify-between gap-4">
        <BrandLink />
      </header>
      <main className={`xm-container pb-20 ${narrow ? "max-w-[560px] pt-6" : "max-w-[1120px] pt-2"}`}>{children}</main>
      <p className="pb-8 text-center text-[15px] text-muted">
        TravelXM, San José, Costa Rica. <span className="italic">Pura Vida</span>
      </p>
    </div>
  );
}

export default async function QuoteLinkPage({ searchParams }: PageProps<"/quote-link">) {
  const [link, viewer, sp, jar] = await Promise.all([currentLink(), getViewer(), searchParams, cookies()]);
  const outcome = linkOutcome(link, viewer?.id ?? null);

  if (outcome === "own") redirect(`/quotes/${link!.quoteId}`);

  const thread = outcome === "view" || outcome === "other" ? await getLinkThread(link!.quoteId, { anyOrigin: Boolean(link!.colleagueId) }) : null;

  if (outcome === "ask" || !thread || !isQuoteStatus(thread.quote.status)) {
    const wasReal = Boolean(link) || jar.has(LINK_COOKIE_OLD);
    return (
      <Frame narrow>
        <h1 className="xm-title">{sp.wait === "1" ? "Please wait a few minutes" : wasReal ? "This link has expired" : "This link is not working"}</h1>
        <p className="xm-lead mt-4 mb-8 text-muted">
          {sp.wait === "1"
            ? "This page was opened too many times in a row. Try the button in your email again in ten minutes, or ask for a new link here."
            : wasReal
              ? "The button in our email works for 5 days. Type your email address and we send you a new one."
              : "It may have been cut short when it was copied. Open it again from our email, or type your email address and we send you a new link."}
        </p>
        <FreshLinkForm />
        <p className="mt-8 text-[15px] text-muted">
          Have a password?{" "}
          <Link href="/login?next=/quotes" className="xm-link font-semibold">
            Sign in to the Agents Hub
          </Link>
        </p>
      </Frame>
    );
  }

  const { quote, messages, proposals } = thread;
  const sentTo = maskEmail(quote.advisor?.email ?? "");

  if (outcome === "other") {
    return (
      <Frame narrow>
        <span className="grid size-12 place-items-center rounded-pill bg-sunken text-ink">
          <UserRoundX aria-hidden className="size-6 stroke-[1.75]" />
        </span>
        <h1 className="xm-title mt-5">This quote is for another account</h1>
        <p className="xm-lead mt-4 text-muted">
          You are signed in as <strong className="font-semibold break-all text-ink">{viewer!.email}</strong>. This quote was sent to <strong className="font-semibold break-all text-ink">{sentTo}</strong>. To keep the two apart, we do not show it while you are signed in to the other one.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <ActionForm action={switchAccountForLink}>
            <Button type="submit" size="lg" className="w-full sm:w-auto">
              Sign out and open the quote
            </Button>
          </ActionForm>
          <Button asChild variant="secondary" size="lg">
            <Link href="/dashboard">Stay signed in</Link>
          </Button>
        </div>
      </Frame>
    );
  }

  const hasProposal = proposals.length > 0;
  const status = advisorStage(quote.status as Parameters<typeof advisorStage>[0], hasProposal);
  // The same rule as inside the Hub: past its valid-until date everywhere on Earth, it cannot be accepted.
  const expired = status === "quoted" && isQuoteExpired(proposals[0]?.valid_until);
  const can = advisorActions(quote.status as Parameters<typeof advisorActions>[0], { hasProposal, expired });
  const turn = expired ? "expired" : whoseTurn(status);
  const TurnIcon = turn === "expired" ? CalendarX : turn === "you" ? Pointer : status === "lost" || status === "cancelled" ? Ban : turn === "done" ? PartyPopper : Hourglass;
  const open = isOpen(status);
  // The link was checked above, so the options and the steps after acceptance of this one request are read for the visitor.
  const extras = await getQuoteExtras(createServiceClient(), quote.id, proposals.map((p) => p.id));
  const view = optionsView(proposals, extras.options, quote.accepted_option_id, "/quote-link/proposals");
  // A person in copy: the same page to read, with nothing to press. Only the advisor answers.
  const inCopy = Boolean(link!.colleagueId);
  const advisorFirst = advisorFirstName(quote.advisor?.full_name);
  // What a person in copy reads in place of "you": the advisor by first name.
  const readerName = advisorFirst === "the advisor" ? "The advisor" : advisorFirst;
  const stopToken = inCopy ? (await createServiceClient().from("hub_quote_colleagues").select("stop_token").eq("id", link!.colleagueId!).is("removed_at", null).maybeSingle()).data?.stop_token : null;
  const actions = inCopy ? (
    <p data-read-only className="flex items-start gap-3 rounded-md bg-sunken p-4 text-[16px] text-ink">
      <Eye aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75]" />
      <span>
        <strong className="font-semibold">Only {advisorFirst} can answer this quote.</strong> You are in copy, so this page is for you to read. To change or accept something, talk to {advisorFirst}.
      </span>
    </p>
  ) : (
    <LinkActions quoteId={quote.id} can={{ accept: can.accept, requestChanges: can.requestChanges }} canWrite={open} proposalId={proposals[0]?.id} hasOptions={view.latest.length > 0} />
  );

  return (
    <Frame>
      <header>
        <p className="text-[15px] text-muted">
          {quoteRef(quote)} · for {quote.advisor?.full_name || sentTo}
        </p>
        <h1 className="xm-title mt-1 break-words">{quote.title}</h1>
      </header>

      <div className="mt-6 space-y-6">
        <QuoteSteps status={status} actor={inCopy ? readerName : undefined} />

        <div className={`flex items-start gap-4 rounded-lg p-5 md:p-6 ${turn === "you" ? "bg-ink text-white" : "bg-sunken text-ink"}`}>
          <span className={`grid size-11 shrink-0 place-items-center rounded-pill ${turn === "you" ? "bg-white/15" : "bg-card"}`}>
            <TurnIcon aria-hidden className="size-5 stroke-[1.75]" />
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-ui text-[18px] font-semibold">
              {turn === "expired" ? "This quote has expired" : turn === "you" ? (inCopy ? `${advisorFirst === "the advisor" ? "The advisor" : advisorFirst}’s turn` : "Your turn") : turn === "done" ? QUOTE_STAGES[status].label : "With our team"}
              {turn === "travelxm" ? <StageBadge status={status} onSunken /> : null}
            </p>
            <p className={`mt-1 text-[16px] ${turn === "you" ? "text-white/85" : "text-body"}`}>
              {inCopy && turn === "expired"
                ? `${advisorFirst === "the advisor" ? "The advisor" : advisorFirst} can ask TravelXM to renew it.`
                : inCopy && turn === "you"
                  ? `${advisorFirst === "the advisor" ? "The advisor" : advisorFirst} can accept the quote or ask for changes.`
                  : turn === "expired"
                    ? "Ask us to renew it: write to our team below. You can also ask for changes."
                    : QUOTE_STAGES[status].next}
            </p>
          </div>
        </div>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
          {/* A quote with options takes the full width, so they stand side by side on a desktop. */}
          {view.latest.length ? (
            <div className="min-w-0 xl:col-span-2">
              <ProposalCard
                proposals={proposals}
                expired={expired}
                acceptedId={quote.accepted_proposal_id}
                acceptedLabel={view.acceptedLabel}
                reader={inCopy ? readerName : undefined}
                fileBase="/quote-link/proposals"
                optionsArea={
                  <QuoteOptions quoteId={quote.id} proposalId={proposals[0].id} options={view.latest} shared={view.shared} fileBase="/quote-link/proposals" acceptedId={quote.accepted_option_id} choose={can.accept && !inCopy ? "link" : undefined} reader={inCopy ? readerName : undefined} />
                }
              />
            </div>
          ) : null}
          <div className="min-w-0 space-y-6">
            {view.latest.length ? null : hasProposal ? (
              <ProposalCard proposals={proposals} expired={expired} acceptedId={quote.accepted_proposal_id} acceptedLabel={view.acceptedLabel} reader={inCopy ? readerName : undefined} fileBase="/quote-link/proposals" />
            ) : (
              <QuoteSection id="your-quote" title={open ? (inCopy ? "The quote is being prepared" : "Your quote is being prepared") : inCopy ? "The quote" : "Your quote"} description={open ? "We email you as soon as it is ready." : undefined}>
                {open ? <p className="text-[16px] text-body">{inCopy ? "Nothing to see yet. You get an email when the quote is ready." : "Nothing to do for now. You can write to our team below."}</p> : <p className="text-[16px] text-muted">No quote was sent for this request.</p>}
              </QuoteSection>
            )}

            {hasAfterStage(status) ? (
              <QuoteSection id="after-you-accept" title={inCopy ? "After the quote was accepted" : "After you accept"} description="The next steps for this trip, with their dates.">
                <AfterSteps after={extras.after} today={hubToday()} reader={inCopy ? readerName : undefined} />
              </QuoteSection>
            ) : null}

            <QuoteSection id="conversation" title="Conversation" description={inCopy ? `What ${advisorFirst} and TravelXM have written so far.` : "Questions or details to add? Write to our team here."}>
              <ol className="mb-6 space-y-4" aria-label="Conversation">
                {messages.map((m) =>
                  m.kind === "event" ? (
                    <li key={m.id} className="text-center text-[15px] text-muted">
                      {m.body} <time dateTime={m.created_at}>{formatDate(m.created_at, { month: "short", day: "numeric" })}</time>
                    </li>
                  ) : (
                    <li key={m.id} className={`flex flex-col ${m.from_staff ? "items-start" : "items-end"}`}>
                      <p className="mb-1 px-1 text-[15px] text-muted">
                        <span className="font-semibold text-ink">{m.from_staff ? "TravelXM" : m.sender_name || quote.advisor?.full_name || "You"}</span> · <time dateTime={m.created_at}>{formatDate(m.created_at, { month: "short", day: "numeric" })}</time>
                      </p>
                      <p className={`max-w-[min(100%,60ch)] rounded-lg px-4 py-3 text-[16px] leading-relaxed break-words whitespace-pre-line ${m.from_staff ? "bg-sunken text-ink" : "bg-ink text-white"}`}>{m.body}</p>
                    </li>
                  ),
                )}
              </ol>
              {actions}
              {open ? null : <p className="mt-6 text-[16px] text-muted">This request is closed.</p>}
            </QuoteSection>
          </div>

          <QuoteSection id="request" title="The request" description={inCopy ? "What was asked for." : "What we noted from your email."}>
            <QuoteDetails quote={quote} />
          </QuoteSection>
        </div>

        {inCopy ? (
          <p className="text-[15px] text-muted">
            This page shows this one quote, to read. It works until {formatDay(link!.expiresAt.slice(0, 10))}; each new email about the quote brings a new button.
            {stopToken ? (
              <>
                {" "}
                <Link href={stopPath(stopToken)} className="xm-link font-semibold">
                  Stop sending me emails about this quote
                </Link>
              </>
            ) : null}
          </p>
        ) : (
        <p className="text-[15px] text-muted">
          This page shows this one quote, to read. It works until {formatDay(link!.expiresAt.slice(0, 10))}. Forwarding the email shows the quote to whoever opens it, but only you can answer: we ask for a code sent to your own address first.
        </p>
        )}
      </div>
    </Frame>
  );
}

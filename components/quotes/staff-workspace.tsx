"use client";

import { createContext, useContext, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, Calculator, CalendarPlus, Ellipsis, Eye, Flag, HandCoins, History, Plane, RotateCcw, Send, TriangleAlert, type LucideIcon } from "lucide-react";
import { setQuoting } from "@/app/actions/quote-desk";
import { sendQuoteOptions } from "@/app/actions/quote-life";
import { sendQuoteProposal } from "@/app/actions/quotes";
import { AdminHeader } from "@/components/admin/ui";
import { HoldBar } from "@/components/quotes/hold-bar";
import { ItineraryFields } from "@/components/quotes/itinerary-form";
import { QuotingDialog, QuotingNote } from "@/components/quotes/quoting";
import { SendButtons } from "@/components/quotes/send-buttons";
import { AfterForm, CloseForm, ReopenForm, StageForm, ValidUntilForm } from "@/components/quotes/staff-life";
import { StaffTimeline } from "@/components/quotes/staff-timeline";
import { Button } from "@/components/ui/button";
import { Help } from "@/components/ui/help";
import { Dialog, DialogContent, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/overlay";
import { notify } from "@/components/ui/toast";
import type { QuoteAfter } from "@/lib/hub/quote-after";
import type { StaffCloseKind } from "@/lib/hub/quote-closing";
import { draftFromHeld, emptyQuote, quoteProblem, quoteToSend, type QuoteDraft } from "@/lib/hub/quote-draft";
import { costaRicaWhen, heldArgs, heldName, type Held, type HeldArgs } from "@/lib/hub/quote-held";
import type { QuoteStatus } from "@/lib/hub/quote-stages";
import { TIMELINE, stageNeeds, type Quoting, type TimelineStatus, type TimelineStep } from "@/lib/hub/quote-timeline";
import { draftKey, useDraft, writeDraft } from "@/lib/use-draft";
import { keepPage } from "@/lib/keep-page";

/** What is being asked in a dialog. `start`: what was typed, when it comes back from an undo. */
type Ask = { what: "stage"; to: Exclude<TimelineStatus, "quoting"> } | { what: "quoting" } | { what: "valid_until" | "after" | "close" | "reopen"; start?: HeldArgs };
const AskContext = createContext<(ask: Ask) => void>(() => {});

/** A button elsewhere on the page that opens one of the forms, for example "Edit" beside the payments. */
export function AskButton({ what, children }: { what: "after"; children: React.ReactNode }) {
  const ask = useContext(AskContext);
  return (
    <Button variant="secondary" size="sm" onClick={() => ask({ what })}>
      {children}
    </Button>
  );
}

function QuoteForm({ quoteId, draftId, hasProposal, minDate, allowMany, onClose }: { quoteId: number; draftId: string; hasProposal: boolean; minDate: string; allowMany: boolean; onClose: () => void }) {
  const router = useRouter();
  const draft = useDraft<QuoteDraft>(draftId) ?? emptyQuote();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    title.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, []);
  const send = (sendAt?: string) => {
    const problem = quoteProblem(draft);
    setError(problem);
    if (problem) return;
    startTransition(async () => {
      const q = quoteToSend(draft);
      const res = q.kind === "proposal" ? await keepPage(sendQuoteProposal)(quoteId, q.input, sendAt) : await keepPage(sendQuoteOptions)(quoteId, q.input, sendAt);
      if (!res.ok) return setError(res.error);
      writeDraft(draftId, null);
      if (sendAt) notify.success(`Planned for ${costaRicaWhen(sendAt)}, Costa Rica time.`);
      onClose();
      router.refresh();
    });
  };
  return (
    <form
      noValidate
      aria-labelledby="quote-form-title"
      className="mt-5 border-t border-line pt-5"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <h2 id="quote-form-title" ref={title} tabIndex={-1} className="mb-4 font-ui text-[18px] font-semibold text-ink outline-none">
        {hasProposal ? "New version of the quote" : "The quote"}
      </h2>
      <ItineraryFields value={draft} onChange={(change) => writeDraft<QuoteDraft>(draftId, (now) => change(now ?? emptyQuote()))} scope={`q${quoteId}`} minDate={minDate} allowMany={allowMany} />
      {error ? (
        <p role="alert" className="mt-4 text-[16px] text-danger">
          {error}
        </p>
      ) : null}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <SendButtons label={hasProposal ? "Send new version" : "Send quote"} pending={pending} onLater={send} />
        <Button variant="ghost" onClick={onClose}>
          Not now
        </Button>
      </div>
    </form>
  );
}

type Main = { label: string; icon: LucideIcon; run: () => void; /** Possible, but nobody needs to do it now. */ quiet?: boolean };

/**
 * A quote request in Admin: what waits to be sent, the stage line, and the one
 * thing to do next. Everything else is one press away, in "More" or in the
 * closed lines at the side (`children`). `status` and the rest already include
 * what has not been sent to the advisor yet.
 */
export function StaffWorkspace({
  quoteId,
  userId,
  canAnswer,
  title,
  description,
  status,
  pending,
  steps,
  held,
  failures,
  hasProposal,
  expired,
  validUntil,
  versions,
  after,
  quoting,
  closeKinds,
  minDate,
  today,
  start,
  note,
  children,
}: {
  quoteId: number;
  userId: string;
  canAnswer: boolean;
  title: string;
  description: React.ReactNode;
  status: QuoteStatus;
  /** The stage shown has not left yet. */
  pending: boolean;
  steps: TimelineStep[];
  held: Held[];
  failures: Held[];
  hasProposal: boolean;
  expired: boolean;
  validUntil: string | null;
  /** The versions before the latest one, newest first. */
  versions: { version: number; href: string }[];
  after: QuoteAfter | null;
  /** The team is working on the quote (only the team sees it), with its note. */
  quoting: Quoting | null;
  closeKinds: StaffCloseKind[];
  minDate: string;
  today: string;
  /** The step the board was asked for: the page opens with what it needs. */
  start?: TimelineStatus | "close";
  /** Where the request stands, in one line. */
  note: React.ReactNode;
  children: React.ReactNode;
}) {
  const opening = !canAnswer || !start || start === status || start === "quoting" ? null : start;
  const startWriting = opening !== null && opening !== "close" && stageNeeds(status, opening, hasProposal) === "quote";
  const [ask, setAsk] = useState<Ask | null>(() => (opening === "close" ? (closeKinds.length ? { what: "close" } : null) : opening && !startWriting ? { what: "stage", to: opening } : null));
  const [writing, setWriting] = useState(startWriting);
  // Asked for once: reloading the page, or coming back to it, does not ask again.
  useEffect(() => {
    if (start) window.history.replaceState(null, "", window.location.pathname);
  }, [start]);
  const quoteDraft = draftKey("quote", userId, quoteId);
  const halfWritten = useDraft<QuoteDraft>(quoteDraft) !== null;
  const done = () => setAsk(null);

  const accepted = status === "accepted" || status === "deposit_paid" || status === "booked";
  const closed = status === "lost" || status === "cancelled";
  const router = useRouter();
  const [leaving, startLeaving] = useTransition();
  const moveTo = (to: TimelineStatus) => {
    if (to === "quoting") return setAsk({ what: "quoting" });
    // Nobody but the team knew about Quoting: going back asks nothing and tells nobody.
    if (quoting && to === "request") {
      if (leaving) return;
      return startLeaving(async () => {
        const r = await keepPage(setQuoting)(quoteId, false);
        if (!r.ok) return void notify.error("The request was not moved", { description: r.error });
        notify.success(quoting.note ? "Back in Request. The note is in Private notes." : "Back in Request.");
        router.refresh();
      });
    }
    if (stageNeeds(status, to, hasProposal) === "quote") setWriting(true);
    else setAsk({ what: "stage", to });
  };
  const onUndone = (undone: Pick<Held, "kind" | "args">) => {
    const start = heldArgs(undone);
    switch (undone.kind) {
      case "message":
        // What is already in the box stays, under what came back.
        writeDraft<string>(draftKey("reply", userId, quoteId), (now) => [start.body, now].filter(Boolean).join("\n\n"));
        requestAnimationFrame(() => document.getElementById("quote-message")?.focus());
        return;
      case "proposal":
      case "options":
        writeDraft(quoteDraft, draftFromHeld(start));
        return setWriting(true);
      case "after":
        return setAsk({ what: "after", start });
      case "valid_until":
      case "close":
      case "reopen":
        return setAsk({ what: undone.kind, start });
    }
  };

  const write = () => setWriting(true);
  const main: Main | null = closed
    ? { label: "Reopen this request", icon: RotateCcw, run: () => setAsk({ what: "reopen" }), quiet: true }
    : status === "request" || (status === "quoted" && !hasProposal)
      ? { label: "Send the quote", icon: Send, run: write }
      : status === "renegotiating"
        ? { label: "Send a new version", icon: Send, run: write }
        : status === "quoted"
          ? expired
            ? { label: "Renew the date", icon: CalendarPlus, run: () => setAsk({ what: "valid_until" }) }
            : { label: "Send a new version", icon: Send, run: write, quiet: true }
          : status === "accepted"
            ? { label: "Record the deposit", icon: HandCoins, run: () => moveTo("deposit_paid") }
            : status === "deposit_paid"
              ? { label: "Mark as booked", icon: Plane, run: () => moveTo("booked") }
              : status === "booked"
                ? { label: "Mark as completed", icon: Flag, run: () => moveTo("completed") }
                : null;
  const MainIcon = main?.icon;
  const showMain = canAnswer && main && !writing;
  const canRevise = canAnswer && (accepted || (status === "quoted" && hasProposal && expired));
  const canDate = canAnswer && hasProposal && !closed && status !== "completed";
  const canClose = canAnswer && closeKinds.length > 0;
  const canStart = canAnswer && status === "request" && !pending && !quoting && !writing;

  const asked: Record<Exclude<Ask["what"], "quoting">, { title: string; help?: string }> = {
    stage: { title: ask?.what === "stage" ? (ask.to === "deposit_paid" && status === "accepted" ? "Record the deposit" : `Move to ${TIMELINE.find((t) => t.status === ask.to)!.label}`) : "" },
    valid_until: { title: expired ? "Renew the quote" : "Change the valid-until date", help: "No new version is sent." },
    after: { title: "Payment and booking" },
    close: { title: "Close this request", help: "It can be reopened at any time." },
    reopen: { title: "Reopen this request", help: "It goes back to the stage it was closed from." },
  };

  return (
    <AskContext value={setAsk}>
      <AdminHeader
        back={{ href: "/admin/quotes", label: "Quotes" }}
        title={title}
        description={description}
        actions={
          <>
            <Button asChild variant="secondary" className="max-sm:px-4">
              <Link href={`/admin/quotes/${quoteId}/as-advisor`}>
                <Eye aria-hidden /> See it as the advisor
              </Link>
            </Button>
            {canRevise || canDate || canClose || versions.length ? (
              <Menu modal={false}>
                <MenuTrigger asChild>
                  <Button data-tour="quote-more-menu" variant="secondary" className="max-sm:px-4">
                    <Ellipsis aria-hidden /> More
                  </Button>
                </MenuTrigger>
                <MenuContent className="w-[min(320px,calc(100vw-24px))]">
                  {canRevise ? (
                    <MenuItem onSelect={write}>
                      <Send aria-hidden /> Send a new version
                    </MenuItem>
                  ) : null}
                  {canDate ? (
                    <MenuItem onSelect={() => setAsk({ what: "valid_until" })}>
                      <CalendarPlus aria-hidden /> Change the valid-until date
                    </MenuItem>
                  ) : null}
                  {versions.map((v) => (
                    <MenuItem key={v.version} asChild>
                      <a href={v.href} target="_blank" rel="noopener noreferrer">
                        <History aria-hidden /> Open version {v.version} <span className="sr-only">(opens in a new tab)</span>
                      </a>
                    </MenuItem>
                  ))}
                  {canClose ? (
                    <>
                      {canRevise || canDate || versions.length ? <MenuSeparator /> : null}
                      <MenuItem onSelect={() => setAsk({ what: "close" })}>
                        <Archive aria-hidden /> {closed ? "Change how it was closed" : "Close this request"}
                      </MenuItem>
                    </>
                  ) : null}
                </MenuContent>
              </Menu>
            ) : null}
          </>
        }
      />

      <HoldBar quoteId={quoteId} held={held} canAnswer={canAnswer} onUndone={onUndone} />

      {failures.map((f) => (
        <p key={f.id} role="alert" data-not-sent className="mb-6 flex items-start gap-3 rounded-md border border-danger bg-card p-4 text-[16px] text-ink">
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-danger" />
          <span className="min-w-0 break-words">
            <strong className="font-semibold">Not sent: {heldName(f)}.</strong> {f.problem} Send it again if it is still needed.
          </span>
        </p>
      ))}

      <section aria-label="Stage" className="rounded-lg bg-card p-5 shadow-card md:p-6">
        <StaffTimeline steps={steps} pending={pending} onMove={canAnswer ? moveTo : undefined} />
        <div className="mt-5 flex flex-col gap-4 border-t border-line pt-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-1 text-[16px] text-ink">
            <div className="min-w-0">
              {note}
              {quoting ? <QuotingNote quoting={quoting} onEdit={canAnswer ? () => setAsk({ what: "quoting" }) : undefined} className="mt-3 lg:max-w-[560px]" /> : null}
              {halfWritten && !writing && canAnswer ? <p className="text-[15px] text-body">Your half-written quote is kept.</p> : null}
            </div>
            <Help about="the stage">Press a step to move the request there. The advisor is told, and the Booking in Zoho follows. A change made in Zoho shows here within minutes.</Help>
          </div>
          <div className="flex shrink-0 flex-col gap-3 empty:hidden sm:flex-row">
          {canStart ? (
            <Button size="lg" variant="secondary" onClick={() => setAsk({ what: "quoting" })}>
              <Calculator aria-hidden /> Start quoting
            </Button>
          ) : null}
          {showMain && MainIcon ? (
            <Button data-tour="quote-main" size="lg" variant={main.quiet ? "secondary" : "solid"} onClick={main.run} className={main.quiet ? "shrink-0" : "hidden shrink-0 lg:inline-flex"}>
              <MainIcon aria-hidden /> {main.label}
            </Button>
          ) : null}
          </div>
        </div>
        {writing && canAnswer ? <QuoteForm quoteId={quoteId} draftId={quoteDraft} hasProposal={hasProposal} minDate={minDate} allowMany={!accepted} onClose={() => setWriting(false)} /> : null}
      </section>

      <div className="mt-6 pb-20 lg:pb-0">{children}</div>

      {/* On a phone the one thing to do next stays under the thumb. */}
      {showMain && MainIcon && !main.quiet ? (
        <div data-main-action data-tour="quote-main" data-bottom-bar className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] lg:hidden">
          <Button size="lg" block onClick={main.run}>
            <MainIcon aria-hidden /> {main.label}
          </Button>
        </div>
      ) : null}

      <QuotingDialog quoteId={quoteId} quoting={quoting} open={ask?.what === "quoting"} onClose={done} />
      <Dialog open={ask !== null && ask.what !== "quoting"} onOpenChange={(v) => (v ? null : done())}>
        {ask && ask.what !== "quoting" ? (
          <DialogContent title={asked[ask.what].title} description={asked[ask.what].help} side="sheet">
            {ask.what === "stage" ? (
              <StageForm quoteId={quoteId} from={status} to={ask.to} after={after} today={today} onDone={done} />
            ) : ask.what === "valid_until" ? (
              <ValidUntilForm quoteId={quoteId} current={validUntil} start={ask.start?.valid_until} minDate={minDate} onDone={done} />
            ) : ask.what === "after" ? (
              <AfterForm quoteId={quoteId} current={ask.start?.details ?? after} today={today} onDone={done} />
            ) : ask.what === "close" ? (
              <CloseForm quoteId={quoteId} kinds={closeKinds} start={ask.start} minDate={today} onDone={done} />
            ) : (
              <ReopenForm quoteId={quoteId} start={ask.start?.message} onDone={done} />
            )}
          </DialogContent>
        ) : null}
      </Dialog>
    </AskContext>
  );
}

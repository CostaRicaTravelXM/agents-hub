"use client";

import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Hourglass, MailSearch, Send, Undo2 } from "lucide-react";
import { previewHeldEmail, releaseHeld, sendHeldNow, undoHeld } from "@/app/actions/quote-desk";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { notify } from "@/components/ui/toast";
import { costaRicaWhen, countdown, heldName, heldSaid, waitingNow, type Held } from "@/lib/hub/quote-held";
import { cn } from "@/lib/utils";
import { keepPage } from "@/lib/keep-page";

const everySecond = (tick: () => void) => {
  const timer = setInterval(tick, 1000);
  return () => clearInterval(timer);
};
/** The browser's clock, in seconds. 0 until the page is live: the server does not know when it will be read. */
const useClock = () => useSyncExternalStore(everySecond, () => Math.floor(Date.now() / 1000), () => 0);

const action = "inline-flex min-h-11 items-center gap-2 rounded-pill px-4 font-ui text-[15px] font-semibold whitespace-nowrap transition-[background-color,scale] duration-120 ease-standard active:scale-[.98] disabled:opacity-[.42] [&_svg]:size-5 [&_svg]:stroke-[1.75]";
const onDark = cn(action, "bg-white/15 text-white hover:bg-white/25");
const onWhite = cn(action, "bg-white text-ink hover:bg-sunken");
const onLight = cn(action, "border border-control bg-card text-ink hover:border-ink");

/**
 * "Quote sent. The advisor is told in 4:32. Undo · Send now · Preview the
 * email": what the team just did and the advisor does not know yet. Several
 * things leave together, as one email, and each can be undone. What was planned
 * for later is listed under it with its date.
 */
export function HoldBar({ quoteId, held, canAnswer, onUndone }: { quoteId: number; held: Held[]; canAnswer: boolean; onUndone: (undone: Pick<Held, "kind" | "args">) => void }) {
  const router = useRouter();
  const clock = useClock();
  const [pending, startTransition] = useTransition();
  const [listed, setListed] = useState(false);
  const [email, setEmail] = useState<{ subject: string; html: string } | null>(null);

  const now = waitingNow(held);
  const later = held.filter((h) => h.scheduled);
  const left = now.length && clock ? Date.parse(now[0].release_at) - clock * 1000 : null;
  const tells = now.some((h) => h.tells);

  // At zero it leaves; asked again every ten seconds, in case this computer's clock runs ahead.
  const attempt = canAnswer && left !== null && left <= 0 ? Math.floor(-left / 10_000) : -1;
  useEffect(() => {
    if (attempt < 0 || attempt > 30) return;
    // Without an answer nothing is refreshed: a refresh that cannot reach the Hub leaves the page.
    void releaseHeld(quoteId).then(() => router.refresh(), () => {});
  }, [attempt, quoteId, router]);

  /** Shows what is waiting now, also when the Hub said no: someone else may have undone or sent it. */
  const answered =
    <A extends unknown[], R>(action: (...args: A) => Promise<R>) =>
    async (...args: A) => {
      const res = await action(...args);
      router.refresh();
      return res;
    };
  const undo = (h: Held) =>
    startTransition(async () => {
      const res = await keepPage(answered(undoHeld))(quoteId, h.id);
      if (!res.ok) notify.error("It was not undone", { description: res.error });
      else {
        notify.info("Undone. The advisor was told nothing.");
        onUndone(res.data!);
      }
    });
  const sendNow = (heldId?: number) =>
    startTransition(async () => {
      const res = await keepPage(answered(sendHeldNow))(quoteId, heldId);
      if (!res.ok) notify.error("It was not sent", { description: res.error });
    });
  const preview = (scheduled: boolean) =>
    startTransition(async () => {
      const res = await keepPage(previewHeldEmail)(quoteId, scheduled);
      if (!res.ok) notify.error("The email cannot be shown", { description: res.error });
      else if (!res.data) notify.info("No email leaves for this.");
      else setEmail(res.data);
    });

  const said = now.length === 1 ? heldSaid(now[0]) : `${now.length} changes made.`;
  const time = left === null ? "a few minutes" : countdown(left);
  const several = now.length > 1;
  const undoable = now.filter((h) => h.kind !== "created");
  return (
    <>
      {/* Said once per change, not every second. Always on the page, so a reader notices when it fills. */}
      <p role="status" className="sr-only">
        {now.length ? `${said} ${tells ? "The advisor is told in a few minutes." : ""} You can still undo it.` : ""}
      </p>
      {now.length ? (
        <section aria-label="Not sent yet" data-hold-bar data-tour="quote-hold" className="sticky top-[72px] z-30 mb-6 rounded-lg bg-ink p-4 text-white shadow-raised md:px-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between lg:gap-5">
            <p className="flex min-w-0 items-start gap-3 text-[16px]">
              <Hourglass aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75]" />
              <span className="min-w-0">
                <strong className="font-semibold">{said}</strong>{" "}
                {left !== null && left <= 0 ? (
                  "Leaving now…"
                ) : (
                  <>
                    {tells ? (now[0].kind === "created" ? "The first email leaves in " : "The advisor is told in ") : "You can undo it for "}
                    <span role="timer" className="font-semibold tabular-nums">
                      {time}
                    </span>
                    .
                  </>
                )}
              </span>
            </p>
            {canAnswer ? (
              <div className="flex shrink-0 flex-wrap gap-2">
                {several ? (
                  // On a phone the list folds: the bar stays in view and must not fill the screen.
                  <button type="button" aria-expanded={listed} aria-controls="held-list" onClick={() => setListed(!listed)} className={cn(onWhite, "lg:hidden")}>
                    <Undo2 aria-hidden /> {listed ? "Hide" : "Undo"}
                  </button>
                ) : undoable.length ? (
                  <button type="button" disabled={pending} onClick={() => undo(undoable[0])} className={onWhite}>
                    <Undo2 aria-hidden /> Undo
                  </button>
                ) : null}
                <button type="button" disabled={pending} onClick={() => sendNow()} className={onDark}>
                  <Send aria-hidden /> {tells ? "Send now" : "Finish now"}
                </button>
                {tells ? (
                  <button type="button" disabled={pending} onClick={() => preview(false)} className={onDark}>
                    <MailSearch aria-hidden />
                    <span>
                      Preview<span className="max-sm:sr-only"> the email</span>
                    </span>
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          {several ? (
            <ul id="held-list" className={cn("mt-3 max-h-[30dvh] overflow-y-auto border-t border-white/20 pt-1", !listed && "max-lg:hidden")}>
              {undoable.map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-3 py-1 text-[15px]">
                  <span className="min-w-0 truncate">{heldName(h)}</span>
                  {canAnswer ? (
                    <button type="button" disabled={pending} onClick={() => undo(h)} className={onDark}>
                      <Undo2 aria-hidden /> Undo<span className="sr-only">: {heldName(h)}</span>
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {later.length ? (
        <section aria-label="Planned for later" data-planned className="mb-6 rounded-lg bg-card px-4 shadow-card md:px-5">
          <ul className="divide-y divide-line">
            {later.map((h) => (
              <li key={h.id} className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between lg:gap-5">
                <p className="flex min-w-0 items-start gap-3 text-[16px] text-ink">
                  <CalendarClock aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-muted" />
                  <span className="min-w-0">
                    <strong className="font-semibold break-words">{heldName(h)}</strong>
                    <span className="block text-[15px] text-body">Planned for {costaRicaWhen(h.release_at)}, Costa Rica time</span>
                  </span>
                </p>
                {canAnswer ? (
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <button type="button" disabled={pending} onClick={() => undo(h)} className={onLight}>
                      <Undo2 aria-hidden /> Undo
                    </button>
                    <button type="button" disabled={pending} onClick={() => sendNow(h.id)} className={onLight}>
                      <Send aria-hidden /> Send now
                    </button>
                    <button type="button" disabled={pending} onClick={() => preview(true)} className={onLight}>
                      <MailSearch aria-hidden /> Preview the email
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <Dialog open={Boolean(email)} onOpenChange={(v) => (v ? null : setEmail(null))}>
        <DialogContent title="The email the advisor gets" description={email ? `Subject: ${email.subject}` : undefined} className="h-[min(760px,88dvh)] w-[min(720px,calc(100vw-32px))]">
          {/* No permissions at all: nothing in the email can run, open or be sent from here. */}
          <iframe title="Preview of the email" sandbox="" srcDoc={email?.html ?? ""} className="h-full min-h-[420px] w-full rounded-md border border-line bg-white" />
        </DialogContent>
      </Dialog>
    </>
  );
}

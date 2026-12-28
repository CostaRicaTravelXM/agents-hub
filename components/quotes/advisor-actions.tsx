"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleX, PencilLine, RotateCcw, ScrollText } from "lucide-react";
import { requestQuoteChanges } from "@/app/actions/quotes";
import { acceptQuote, closeQuoteAsAdvisor, reopenQuote } from "@/app/actions/quote-life";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { Confirm, Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";
import { notify } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { CancellationPolicyDialog } from "@/components/quotes/cancellation-policy";
import type { CancellationPolicy } from "@/lib/hub/cancellation-policy";
import { ADVISOR_CLOSE_REASONS } from "@/lib/hub/quote-closing";
import { keepPage } from "@/lib/keep-page";

/**
 * Accept the quote, ask for changes, or cancel the request: only what is
 * allowed is shown. The page works `can` out with advisorActions(): the stage,
 * whether a quote was really sent, and whether it has expired.
 *
 * `proposalId` is the version on the page: accepting names it, so a newer
 * version sent in the meantime is never accepted by accident. `hasOptions`: the
 * quote has several options, and accepting happens on the option itself.
 * `policy`: the published cancellation policy, offered inside the cancel dialog.
 */
export function AdvisorActions({
  quoteId,
  can,
  proposalId,
  hasOptions = false,
  policy = null,
}: {
  quoteId: number;
  can: { accept: boolean; requestChanges: boolean; cancel: boolean };
  proposalId?: number;
  hasOptions?: boolean;
  policy?: CancellationPolicy | null;
}) {
  const router = useRouter();
  const [changes, setChanges] = useState("");
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState("");
  const [why, setWhy] = useState("");
  const [closeError, setCloseError] = useState<string | null>(null);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const run = async (action: "accept" | "request_changes", message?: string) => {
    const res = action === "accept" ? await keepPage(acceptQuote)(quoteId, proposalId!) : await keepPage(requestQuoteChanges)(quoteId, message);
    if (!res.ok) {
      notify.error("That did not work", { description: res.error });
      return false;
    }
    notify.success(action === "accept" ? "Quote accepted. Our team has been told." : "Sent. Our team will update the quote.");
    router.refresh();
    return true;
  };

  const showAccept = can.accept && !hasOptions && proposalId !== undefined;
  // See the comment on the row below.
  const inRow = "w-full @min-[440px]:w-auto @min-[440px]:flex-auto @min-[440px]:px-3 @min-[440px]:text-[16px] @min-[600px]:flex-none @min-[600px]:px-5";
  const rowIcon = "@min-[440px]:hidden @min-[600px]:block";
  if (!showAccept && !can.requestChanges && !can.cancel) return null;
  return (
    // One row for everything an advisor can do. Cancelling is the quiet one, at the far end, so it is seen but not tapped by mistake.
    // The row follows the width of the card it sits in, not of the screen: stacked and full width in a narrow card (a phone),
    // a tight row without icons in a medium one (a laptop, beside the request), the roomy row in a wide one.
    <div className="@container">
      <div data-quote-actions className="flex flex-col gap-3 @min-[440px]:flex-row @min-[440px]:items-center @min-[440px]:gap-2 @min-[600px]:gap-3">
        {showAccept ? (
          <Confirm
            trigger={
              <Button size="lg" className={inRow}>
                <Check aria-hidden className={rowIcon} /> Accept quote
              </Button>
            }
            title="Accept this quote?"
            body="We will take it as your client's go-ahead and send you the deposit details."
            confirmLabel="Accept quote"
            onConfirm={async () => {
              await run("accept");
            }}
          />
        ) : null}
        {can.requestChanges ? (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button variant="secondary" size="lg" className={inRow}>
                <PencilLine aria-hidden className={rowIcon} /> Request changes
              </Button>
            </DialogTrigger>
            <DialogContent title="What should we change?" description={hasOptions ? "This is for the whole quote, whichever option it is about." : undefined}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  startTransition(async () => {
                    if (await run("request_changes", changes)) {
                      setChanges("");
                      setOpen(false);
                    }
                  });
                }}
              >
                <label htmlFor="quote-changes" className="sr-only">
                  What should we change?
                </label>
                <Textarea id="quote-changes" value={changes} onChange={(e) => setChanges(e.target.value)} rows={5} maxLength={4000} placeholder="For example: one room less, and a hotel closer to the beach." autoFocus />
                <Button type="submit" size="lg" block className="mt-4" loading={pending} disabled={!changes.trim()}>
                  Send to TravelXM
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        ) : null}
        {can.cancel ? (
          <Dialog
            open={closing}
            onOpenChange={(v) => {
              setClosing(v);
              if (!v) setCloseError(null);
            }}
          >
            <DialogTrigger asChild>
              <Button variant="secondary" size="lg" className={cn(inRow, (showAccept || can.requestChanges) && "@min-[600px]:ml-auto")}>
                <CircleX aria-hidden className={rowIcon} /> Cancel request
              </Button>
            </DialogTrigger>
            <DialogContent title="Cancel this request?" description="Our team stops working on it. You can ask again later: the request and the conversation are kept.">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!reason) return setCloseError("Choose one of the reasons.");
                  if (reason === "other" && !why.trim()) return setCloseError("Tell us in a few words why.");
                  setCloseError(null);
                  startTransition(async () => {
                    const res = await keepPage(closeQuoteAsAdvisor)(quoteId, { reason, note: why });
                    if (!res.ok) return setCloseError(res.error);
                    notify.success("Request cancelled. Our team has been told.");
                    setClosing(false);
                    router.refresh();
                  });
                }}
              >
                {policy ? (
                  <p className="mb-5 rounded-md bg-sunken px-4 py-2 text-[16px] text-body">
                    Has your client already booked?{" "}
                    <button
                      type="button"
                      onClick={() => setPolicyOpen(true)}
                      aria-haspopup="dialog"
                      className="xm-link inline-flex min-h-11 items-center gap-2 text-left font-ui font-semibold"
                    >
                      <ScrollText aria-hidden className="size-5 shrink-0 stroke-[1.75]" /> See our cancellation policy
                    </button>
                  </p>
                ) : null}
                <fieldset>
                  <legend className="font-ui text-[16px] font-semibold text-ink">Why are you cancelling it?</legend>
                  <div className="mt-3 space-y-2">
                    {ADVISOR_CLOSE_REASONS.map((r) => (
                      <label key={r.key} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-line px-4 py-2 text-[16px] text-ink has-[:checked]:border-ink has-[:checked]:bg-sunken has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink">
                        <input type="radio" name="close-reason" value={r.key} checked={reason === r.key} onChange={() => (setReason(r.key), setCloseError(null))} className="size-5 shrink-0 accent-[var(--color-ink)]" />
                        {r.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label htmlFor="close-why" className="mt-4 mb-2 block font-ui text-[15px] font-semibold text-ink">
                  {reason === "other" ? "Tell us in a few words" : "Anything to add?"}
                  {reason === "other" ? null : <span className="ml-1.5 font-normal text-muted">optional</span>}
                </label>
                <Textarea id="close-why" value={why} onChange={(e) => setWhy(e.target.value)} rows={3} maxLength={500} />
                {closeError ? (
                  <p role="alert" className="mt-3 text-[16px] text-danger">
                    {closeError}
                  </p>
                ) : null}
                <div className="mt-5 flex flex-col gap-3 sm:flex-row-reverse">
                  <Button type="submit" size="lg" loading={pending} className="w-full bg-danger hover:bg-[#a84e2b] sm:w-auto">
                    Cancel request
                  </Button>
                  <Button type="button" size="lg" variant="ghost" onClick={() => setClosing(false)} className="w-full sm:w-auto">
                    Keep it open
                  </Button>
                </div>
              </form>
              {/* Opens on top; what was chosen and typed in the form above stays as it was. */}
              {policy ? <CancellationPolicyDialog policy={policy} open={policyOpen} onOpenChange={setPolicyOpen} /> : null}
            </DialogContent>
          </Dialog>
        ) : null}
      </div>
    </div>
  );
}

/** On a closed request: the advisor puts it back to work. */
export function ReopenQuote({ quoteId }: { quoteId: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="lg" className="w-full sm:w-auto">
          <RotateCcw aria-hidden /> Ask again for new dates
        </Button>
      </DialogTrigger>
      <DialogContent title="Ask again for this trip?" description="The request goes back to our team with everything that was written before. Tell us what is new: the dates, the travelers, the budget.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            startTransition(async () => {
              const res = await keepPage(reopenQuote)(quoteId, text);
              if (!res.ok) return setError(res.error);
              notify.success("Sent. Our team is on it again.");
              setText("");
              setOpen(false);
              router.refresh();
            });
          }}
        >
          <label htmlFor="reopen-message" className="mb-2 block font-ui text-[15px] font-semibold text-ink">
            What has changed?
            <span className="ml-1.5 font-normal text-muted">optional</span>
          </label>
          <Textarea id="reopen-message" value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={4000} placeholder="For example: they can now travel in June instead of March." />
          {error ? (
            <p role="alert" className="mt-3 text-[16px] text-danger">
              {error}
            </p>
          ) : null}
          <Button type="submit" size="lg" block className="mt-4" loading={pending}>
            Ask again for new dates
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

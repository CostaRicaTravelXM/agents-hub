"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, PencilLine } from "lucide-react";
import { advisorQuoteAction } from "@/app/actions/quotes";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { Confirm, Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";
import { notify } from "@/components/ui/toast";
import { advisorActions, type QuoteStatus } from "@/lib/hub/quote-stages";

/** Accept the quote, ask for changes, or cancel the request: only what the stage allows is shown. */
export function AdvisorActions({ quoteId, status }: { quoteId: number; status: QuoteStatus }) {
  const router = useRouter();
  const can = advisorActions(status);
  const [changes, setChanges] = useState("");
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const run = async (action: "accept" | "request_changes" | "cancel", message?: string) => {
    const res = await advisorQuoteAction(quoteId, action, message);
    if (!res.ok) {
      notify.error("That did not work", { description: res.error });
      return false;
    }
    notify.success(action === "accept" ? "Quote accepted. Our team has been told." : action === "cancel" ? "Request cancelled." : "Sent. Our team will update the quote.");
    router.refresh();
    return true;
  };

  if (!can.accept && !can.requestChanges && !can.cancel) return null;
  return (
    // The two answers to a quote share a row; cancelling sits apart below, so it is never tapped by mistake.
    <div className="flex flex-col gap-3">
      {can.accept || can.requestChanges ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          {can.accept ? (
            <Confirm
              trigger={
                <Button size="lg" className="w-full sm:w-auto">
                  <Check aria-hidden /> Accept quote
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
                <Button variant="secondary" size="lg" className="w-full sm:w-auto">
                  <PencilLine aria-hidden /> Request changes
                </Button>
              </DialogTrigger>
              <DialogContent title="What should we change?">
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
        </div>
      ) : null}
      {can.cancel ? (
        <Confirm
          trigger={
            <Button variant="ghost" size="lg" className="w-full sm:-ml-5 sm:w-auto sm:self-start sm:px-5">
              Cancel request
            </Button>
          }
          title="Cancel this request?"
          body="Our team stops working on it. You can always send a new one."
          confirmLabel="Cancel request"
          destructive
          onConfirm={async () => {
            await run("cancel");
          }}
        />
      ) : null}
    </div>
  );
}

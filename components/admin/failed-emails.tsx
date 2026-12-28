"use client";

import { useTransition } from "react";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { retryFailedEmails } from "@/app/actions/notifications";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/toast";
import { keepPage } from "@/lib/keep-page";

/** Admin > Notifications: emails the Hub gave up on. Not shown when there are none. */
export function FailedEmails({ failed, canRetry, canSend }: { /** In the last 30 days. */ failed: number; /** Of those, the ones recent enough to send again. */ canRetry: number; canSend: boolean }) {
  const [pending, startTransition] = useTransition();
  const some = (n: number) => `${n.toLocaleString("en-US")} email${n === 1 ? "" : "s"}`;
  return (
    <section aria-labelledby="failed-emails" data-testid="failed-emails" className="mb-6 flex items-start gap-3 rounded-lg bg-sunken p-5">
      <TriangleAlert aria-hidden className="mt-0.5 size-6 shrink-0 stroke-[1.75] text-danger" />
      <div className="min-w-0 text-[16px] text-body">
        <h2 id="failed-emails" className="font-ui text-[18px] font-semibold text-ink">
          {some(failed)} could not be sent in the last 30 days
        </h2>
        <p className="mt-1">The Hub tried five times. This happens when our mailbox does not answer for most of a day, or when an address does not exist.</p>
        <p className="mt-1">
          {canRetry
            ? `${canSend ? "Press Try again" : "Ask an admin to press Try again here"} to send ${canRetry === failed ? (failed === 1 ? "it" : "them") : `the ${canRetry.toLocaleString("en-US")} from the last 7 days`} once more.${canRetry === failed ? "" : " The others are too old: their news is out of date."} If it does not work, ask the person who looks after the mailbox to check it.`
            : "There is nothing to press: their news is out of date. If this number grows, ask the person who looks after the mailbox to check it."}
        </p>
        {canRetry && canSend ? (
          <Button
            variant="secondary"
            className="mt-4"
            loading={pending}
            onClick={() =>
              startTransition(async () => {
                const res = await keepPage(retryFailedEmails)();
                if (!res.ok) notify.error("The emails were not sent again", { description: res.error });
                else notify.success(`Sending ${some(res.data ?? 0)} again.`, { description: "Any that fail again are shown here, after five more tries." });
              })
            }
          >
            <RotateCcw aria-hidden /> Try again
          </Button>
        ) : null}
      </div>
    </section>
  );
}

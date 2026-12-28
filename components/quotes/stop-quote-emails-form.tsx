"use client";

import { useActionState } from "react";
import { stopQuoteEmails } from "@/app/actions/quote-colleagues";
import { Button } from "@/components/ui/button";
import { keepPage } from "@/lib/keep-page";

/** A button, not an automatic stop: mail scanners open links, and must not change anything. */
export function StopQuoteEmailsForm({ token, title, removedBy }: { token: string; title: string | null; /** Who took them out of copy, if anyone. "self": they asked for it here before. */ removedBy: string | null }) {
  const [state, action, pending] = useActionState((_: unknown, data: FormData) => keepPage(stopQuoteEmails)(undefined, data), undefined);
  const about = title ? `the quote “${title}”` : "this quote";
  if ((state && "done" in state && state.done) || removedBy === "self") {
    return (
      <p role="status" className="mt-3 text-[16px] text-body">
        Done. You will get no more emails about {about}, and the button in the emails you already have no longer opens it. Nothing else changes.
      </p>
    );
  }
  return (
    <form action={action} className="mt-3">
      <p className="text-[16px] text-body">
        {removedBy
          ? `You were taken out of copy on ${about} with TravelXM. Press the button to make sure nobody adds you again.`
          : `You are in copy on ${about} with TravelXM. Stop the emails about it? The button in the emails you already have will stop working too.`}
      </p>
      <input type="hidden" name="t" value={token} />
      {state ? (
        <p role="alert" className="mt-3 text-[15px] text-danger">
          {"error" in state ? state.error : "We could not do that just now. Please try again in a minute."}
        </p>
      ) : null}
      <Button type="submit" size="lg" block className="mt-6" loading={pending}>
        Stop these emails
      </Button>
    </form>
  );
}

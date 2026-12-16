"use client";

import { useActionState } from "react";
import Link from "next/link";
import { unsubscribeAnnouncements } from "@/app/actions/notifications";
import { Button } from "@/components/ui/button";

/** A button, not an automatic unsubscribe: mail scanners open links, and must not change anything. */
export function UnsubscribeForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(unsubscribeAnnouncements, undefined);
  if (state?.done) {
    return (
      <p role="status" className="mt-3 text-[16px] text-body">
        Done. You will no longer get announcement emails from the TravelXM Agents Hub. Answers to your own quote requests are still emailed. You can turn announcements back on from your{" "}
        <Link href="/profile" className="xm-link">
          Profile
        </Link>
        .
      </p>
    );
  }
  return (
    <form action={action} className="mt-3">
      <p className="text-[16px] text-body">Stop the emails TravelXM sends to all advisors? You will still see them in the Hub, and answers to your own quote requests are still emailed.</p>
      <input type="hidden" name="t" value={token} />
      {state && !state.done ? (
        <p role="alert" className="mt-3 text-[15px] text-danger">
          This link no longer works. Turn the emails off on your Profile page in the Hub.
        </p>
      ) : null}
      <Button type="submit" size="lg" block className="mt-6" loading={pending}>
        Stop announcement emails
      </Button>
    </form>
  );
}

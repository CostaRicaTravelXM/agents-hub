"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, MailPlus } from "lucide-react";
import { resendQuoteLink, revokeQuoteLink } from "@/app/actions/quote-staff";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/toast";
import { keepPage } from "@/lib/keep-page";

/** "Send the email again" and "Switch the link off", on a request the team created for an advisor. */
export function LinkControls({ quoteId, canSwitchOff }: { quoteId: number; canSwitchOff: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const run = (what: "resend" | "off") =>
    startTransition(async () => {
      const res = what === "resend" ? await keepPage(resendQuoteLink)(quoteId) : await keepPage(revokeQuoteLink)(quoteId);
      if (!res.ok) notify.error(what === "resend" ? "The email was not sent" : "The link was not switched off", { description: res.error });
      else {
        notify.success(what === "resend" ? "A new email is on its way. The button in the earlier email no longer works." : "The link is switched off. The button in the email no longer opens the quote.");
        router.refresh();
      }
    });
  return (
    <div className="mt-4 flex flex-wrap gap-3">
      <Button variant="secondary" size="sm" loading={pending} onClick={() => run("resend")}>
        <MailPlus aria-hidden /> Send the email again
      </Button>
      {canSwitchOff ? (
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => run("off")}>
          <Ban aria-hidden /> Switch the link off
        </Button>
      ) : null}
    </div>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";
import { ScrollText } from "lucide-react";
import { FaqAnswer } from "@/components/hub/faq-answer";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { CANCELLATION_POLICY_TITLE, type CancellationPolicy } from "@/lib/hub/cancellation-policy";
import { cn } from "@/lib/utils";

/**
 * The cancellation policy in a pop-up. The words are the answer of the published
 * FAQ (lib/hub/cancellation-policy.ts), shown the way the FAQs page shows it.
 */
export function CancellationPolicyDialog({ policy, open, onOpenChange }: { policy: CancellationPolicy; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={CANCELLATION_POLICY_TITLE} description={policy.question} side="sheet" className="md:max-h-[min(720px,calc(100dvh-48px))]">
        <div data-cancellation-policy>
          <FaqAnswer answer={policy.answer} />
        </div>
        <p className="mt-6 border-t border-line pt-4 text-[16px] text-body">
          More questions?{" "}
          <Link href={policy.faqsHref} className="xm-link font-semibold">
            Read all FAQs
          </Link>
        </p>
      </DialogContent>
    </Dialog>
  );
}

/** A plain text button that opens the policy. Renders nothing when there is no published policy. */
export function CancellationPolicyButton({ policy, label = CANCELLATION_POLICY_TITLE, className }: { policy: CancellationPolicy | null; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  if (!policy) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={cn("xm-link inline-flex min-h-11 items-center gap-2 text-left font-ui text-[16px] font-semibold", className)}
      >
        <ScrollText aria-hidden className="size-5 shrink-0 stroke-[1.75]" /> {label}
      </button>
      <CancellationPolicyDialog policy={policy} open={open} onOpenChange={setOpen} />
    </>
  );
}

/** The line at the bottom of the quote pages. Renders nothing when there is no published policy. */
export function CancellationPolicyFooter({ policy, className }: { policy: CancellationPolicy | null; className?: string }) {
  if (!policy) return null;
  return (
    <footer data-quote-policy data-tour="quote-policy" className={cn("mt-10 flex flex-wrap items-center gap-x-2 border-t border-line pt-4 text-[15px] text-muted", className)}>
      <span>Good to know before your client books:</span>
      <CancellationPolicyButton policy={policy} />
    </footer>
  );
}

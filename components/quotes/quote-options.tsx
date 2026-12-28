"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleCheck, ExternalLink } from "lucide-react";
import { acceptQuote } from "@/app/actions/quote-life";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { notify } from "@/components/ui/toast";
import { usd } from "@/lib/hub/quote-after";
import { optionHref, optionSummary, type QuoteOption } from "@/lib/hub/quote-options";
import { cn } from "@/lib/utils";
import { keepPage } from "@/lib/keep-page";


/** The event the page behind an email link listens for: the option goes through the 6-digit code step with it. */
export const LINK_CHOOSE_EVENT = "hub-quote-choose-option";
export type LinkChoice = { proposalId: number; optionId: number; label: string };

type Shared = { href: string; isFile: boolean } | null;

/**
 * The options of a quote: side by side when there is room, stacked on a phone.
 * Each has its name, its total, its document and, for the advisor while the
 * quote can be accepted, "Choose this option", which asks once more with the
 * name and the total before anything is accepted.
 *
 * `choose`: "hub" accepts for the signed-in advisor; "link" hands the choice to
 * the email-link page, which asks for the code first; "look" draws the buttons
 * switched off, for the team; absent, the cards only show.
 */
export function QuoteOptions({
  quoteId,
  proposalId,
  options,
  shared,
  fileBase,
  acceptedId = null,
  choose,
  voice = "advisor",
  reader,
}: {
  quoteId: number;
  proposalId: number;
  options: QuoteOption[];
  /** One document that holds every option, when the team sent it that way. */
  shared: Shared;
  fileBase?: string;
  acceptedId?: number | null;
  choose?: "hub" | "link" | "look";
  voice?: "advisor" | "staff";
  /** A person in copy reads it: the advisor's first name, so the accepted option says who accepted it. */
  reader?: string;
}) {
  const router = useRouter();
  const [asking, setAsking] = useState<QuoteOption | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const confirm = () => {
    if (!asking) return;
    setError(null);
    if (choose === "link") {
      window.dispatchEvent(new CustomEvent<LinkChoice>(LINK_CHOOSE_EVENT, { detail: { proposalId, optionId: asking.id, label: optionSummary(asking) } }));
      setAsking(null);
      return;
    }
    startTransition(async () => {
      const res = await keepPage(acceptQuote)(quoteId, proposalId, asking.id);
      if (!res.ok) return setError(res.error);
      notify.success(`You accepted ${asking.name}. Our team has been told.`);
      setAsking(null);
      router.refresh();
    });
  };

  const cols = options.length === 2 ? "@lg:grid-cols-2" : options.length === 3 ? "@xl:grid-cols-3" : "@lg:grid-cols-2 @4xl:grid-cols-4";
  return (
    <div className="@container">
      {choose ? <p className="mb-3 text-[16px] text-body">Compare the options, then choose one. Nothing is accepted until you confirm.</p> : null}
      <ul className={cn("grid gap-4", cols)} aria-label="Options in this quote">
        {options.map((o) => {
          const href = optionHref(o, fileBase);
          const accepted = acceptedId === o.id;
          return (
            <li
              key={o.id}
              data-option={o.position}
              className={cn("flex min-w-0 flex-col rounded-md border p-4", accepted ? "border-success bg-sunken" : "border-line bg-card")}
            >
              <h3 className="font-ui text-[17px] leading-snug font-semibold break-words text-ink">{o.name}</h3>
              {o.total_price !== null ? (
                <p className="mt-2 text-[15px] text-muted">
                  <span className="font-ui text-[24px] leading-none font-bold text-ink tabular-nums">{usd(o.total_price)}</span> total
                </p>
              ) : null}
              {o.note ? <p className="mt-2 text-[15px] leading-relaxed break-words text-body">{o.note}</p> : null}
              {href ? (
                <a href={href} target="_blank" rel="noopener noreferrer" className="xm-link mt-3 inline-flex min-h-11 items-center gap-1.5 self-start text-[16px] font-semibold">
                  {o.file_path ? "Open this option (PDF)" : "Open this option"} <ExternalLink aria-hidden className="size-4 shrink-0 stroke-[2]" />
                  <span className="sr-only">
                    {o.name} (opens in a new tab)
                  </span>
                </a>
              ) : null}
              {accepted ? (
                <p className="mt-auto flex items-center gap-2 pt-3 font-ui text-[16px] font-semibold text-ink">
                  <CircleCheck aria-hidden className="size-5 shrink-0 stroke-[1.75] text-success" /> {voice === "staff" ? "Accepted by the advisor" : reader ? `Accepted by ${reader}` : "You accepted this option"}
                </p>
              ) : choose ? (
                <div className="mt-auto pt-4">
                  <Button block disabled={choose === "look"} onClick={() => (setError(null), setAsking(o))} aria-label={`Choose this option: ${o.name}`} className="px-3">
                    Choose this option
                  </Button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {shared ? (
        <a
          href={shared.href}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-5 inline-flex min-h-12 items-center gap-2 rounded-pill bg-ink px-6 py-2 font-ui text-[16px] font-semibold text-white transition-colors duration-120 ease-standard hover:bg-stone"
        >
          {`Open the quote with all ${voice === "staff" ? "itineraries" : "options"}${shared.isFile ? " (PDF)" : ""}`} <ExternalLink aria-hidden className="size-5 shrink-0 stroke-[1.75]" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      ) : null}

      <Dialog open={Boolean(asking)} onOpenChange={(v) => (v ? null : setAsking(null))}>
        <DialogContent title="Accept this option?">
          {asking ? (
            <div>
              <p className="rounded-md bg-sunken p-4">
                <span className="block font-ui text-[18px] font-semibold break-words text-ink">{asking.name}</span>
                {asking.total_price !== null ? <span className="mt-1 block font-ui text-[26px] leading-tight font-bold text-ink tabular-nums">{usd(asking.total_price)}</span> : null}
              </p>
              <p className="mt-4 text-[16px] leading-relaxed text-body">
                We take this as your client’s go-ahead for this option. Our team will email you the payment details.
                {choose === "link" ? " Next, we ask you for a code sent to your email, to be sure it is you." : ""}
              </p>
              {error ? (
                <p role="alert" className="mt-4 rounded-md border border-danger bg-card p-3 text-[16px] text-danger">
                  {error}
                </p>
              ) : null}
              <div className="mt-6 flex flex-col gap-3 sm:flex-row-reverse">
                <Button size="lg" loading={pending} onClick={confirm} className="w-full sm:w-auto">
                  <Check aria-hidden /> Yes, accept this option
                </Button>
                <Button size="lg" variant="ghost" onClick={() => setAsking(null)} className="w-full sm:w-auto">
                  Go back
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

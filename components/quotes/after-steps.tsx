import { CircleCheck, CircleDot, Hash, StickyNote, TriangleAlert } from "lucide-react";
import { HOW_TO_PAY, afterSteps, type QuoteAfter } from "@/lib/hub/quote-after";

/**
 * "After you accept": what comes next, as a short list with dates. For the
 * advisor (and the page behind an email link) it says how payment works in one
 * plain line; for the team it is the same list as the advisor reads it.
 * `today` is Costa Rica's day.
 */
export function AfterSteps({ after, today, voice = "advisor", reader }: { after: QuoteAfter | null; today: string; voice?: "advisor" | "staff"; /** A person in copy reads it: the advisor's first name. */ reader?: string }) {
  const steps = afterSteps(after, today);
  if (!steps.length) {
    return <p className="text-[16px] text-body">{voice === "staff" ? "Nothing recorded yet. The advisor sees: “Our team will email you the payment details.”" : reader ? `Our team emails the payment details to ${reader}, and the dates will show here.` : "Thank you. Our team will email you the payment details, and the dates will show here."}</p>;
  }
  return (
    <>
      <ol className="space-y-4" aria-label={voice === "staff" ? "What the advisor sees" : "Next steps"}>
        {steps.map((s) => {
          const Icon = s.state === "done" ? CircleCheck : s.state === "overdue" ? TriangleAlert : s.key === "booking" ? Hash : s.key === "note" ? StickyNote : CircleDot;
          return (
            <li key={s.key} data-after={s.key} data-state={s.state} className="flex items-start gap-3">
              <Icon aria-hidden className={`mt-0.5 size-5 shrink-0 stroke-[1.75] ${s.state === "done" ? "text-success" : s.state === "overdue" ? "text-danger" : "text-muted"}`} />
              <span className="min-w-0">
                <span className={`block text-[16px] break-words whitespace-pre-line text-ink ${s.key === "note" ? "" : "font-semibold"}`}>{s.text}</span>
                {s.detail ? <span className="mt-0.5 block text-[15px] text-body">{s.detail}</span> : null}
              </span>
            </li>
          );
        })}
      </ol>
      {voice === "advisor" ? <p className="mt-5 border-t border-line pt-4 text-[15px] text-muted">{reader ? `Nothing is paid in the Hub. Our team emails the payment details to ${reader}.` : HOW_TO_PAY}</p> : null}
    </>
  );
}

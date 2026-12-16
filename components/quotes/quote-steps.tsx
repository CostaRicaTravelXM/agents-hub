import { Check } from "lucide-react";
import type { QuoteStatus } from "@/lib/hub/quote-stages";
import { cn } from "@/lib/utils";

/** A titled card on the advisor's quote page: one thing per card, so the page reads top to bottom. */
export function QuoteSection({ id, title, description, children, className }: { id: string; title: string; description?: string; children: React.ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={cn("rounded-lg bg-card p-5 shadow-card md:p-6", className)}>
      <h2 id={id} className="font-ui text-[20px] font-semibold text-ink">
        {title}
      </h2>
      {description ? <p className="mt-1 text-[16px] text-muted">{description}</p> : null}
      <div className="mt-5">{children}</div>
    </section>
  );
}

export const QUOTE_STEPS = ["Request sent", "Quote ready", "You accept", "Deposit", "Booked"] as const;

/** How many of the five steps are done in each stage. Closed requests have no steps. */
export function stepsDone(status: QuoteStatus): number | null {
  switch (status) {
    case "request":
    case "renegotiating":
      return 1;
    case "quoted":
      return 2;
    case "accepted":
      return 3;
    case "deposit_paid":
      return 4;
    case "booked":
    case "completed":
      return 5;
    default:
      return null;
  }
}

/** Whose move it is, in words an advisor can act on. */
export function whoseTurn(status: QuoteStatus): "you" | "travelxm" | "done" {
  if (status === "quoted") return "you";
  if (status === "completed" || status === "lost" || status === "cancelled" || status === "booked") return "done";
  return "travelxm";
}

/**
 * Where the request is, as five steps. Done steps are green, the one in
 * progress is dark; on a phone only the step in progress is named.
 */
export function QuoteSteps({ status }: { status: QuoteStatus }) {
  const done = stepsDone(status);
  if (done === null) return null;
  const finished = done >= QUOTE_STEPS.length;
  const current = Math.min(done, QUOTE_STEPS.length - 1);
  return (
    <div className="rounded-lg bg-card p-5 shadow-card md:p-6">
      <p className="font-ui text-[16px] font-semibold text-ink sm:sr-only">
        {finished ? "All five steps are done" : `Step ${current + 1} of ${QUOTE_STEPS.length}: ${QUOTE_STEPS[current]}`}
      </p>
      <ol className="mt-3 grid grid-cols-5 gap-2 sm:mt-0 sm:gap-3">
        {QUOTE_STEPS.map((label, i) => {
          const isDone = i < done;
          const isCurrent = !finished && i === current;
          return (
            <li key={label} aria-current={isCurrent ? "step" : undefined} className="min-w-0">
              <span aria-hidden className={cn("block h-2 rounded-pill", isDone ? "bg-success" : isCurrent ? "bg-ink" : "bg-control")} />
              <span className={cn("mt-3 hidden items-center gap-2 font-ui text-[15px] sm:flex", isDone || isCurrent ? "font-semibold text-ink" : "text-muted")}>
                <span
                  aria-hidden
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-pill text-[13px] font-bold tabular-nums",
                    isDone ? "bg-success text-white" : isCurrent ? "bg-ink text-white" : "bg-sunken text-muted",
                  )}
                >
                  {isDone ? <Check className="size-4 stroke-[2.5]" /> : i + 1}
                </span>
                <span className="min-w-0 break-words">{label}</span>
              </span>
              <span className="sr-only">{isDone ? "(done)" : isCurrent ? "(in progress)" : "(not yet)"}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

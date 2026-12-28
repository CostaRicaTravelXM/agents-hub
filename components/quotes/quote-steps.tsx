import { Check } from "lucide-react";
import type { QuoteStatus } from "@/lib/hub/quote-stages";
import { cn } from "@/lib/utils";

/** A titled card on the advisor's quote page: one thing per card, so the page reads top to bottom. */
export function QuoteSection({ id, title, description, children, className, tour }: { id: string; title: string; description?: string; children: React.ReactNode; className?: string; tour?: string }) {
  return (
    <section data-tour={tour} aria-labelledby={id} className={cn("rounded-lg bg-card p-5 shadow-card md:p-6", className)}>
      <h2 id={id} className="font-ui text-[20px] font-semibold text-ink">
        {title}
      </h2>
      {description ? <p className="mt-1 text-[16px] text-muted">{description}</p> : null}
      <div className="mt-5">{children}</div>
    </section>
  );
}

export const QUOTE_STEPS = ["Request sent", "Quote ready", "You accept", "Deposit", "Booked"] as const;
/** The same steps once they are done, so a finished step never reads as one still to come. */
const QUOTE_STEPS_DONE = ["Request sent", "Quote ready", "You accepted", "Deposit received", "Booked"] as const;

/** What a step is called: its done name once it is behind us. While changes are being made, the quote on its way is an updated one. */
function stepLabel(index: number, status: QuoteStatus, isDone: boolean, actor?: string): string {
  // Read by a person in copy, the third step is the advisor's, by name: "Dana accepts".
  if (index === 2 && actor) return isDone ? `${actor} accepted` : `${actor} accepts`;
  if (isDone) return QUOTE_STEPS_DONE[index];
  return index === 1 && status === "renegotiating" ? "Updated quote" : QUOTE_STEPS[index];
}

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
 * progress is dark. A phone has no room for five names, so it says in words
 * which step was the last one done and which comes next. `children` go under
 * the steps in the same card; a closed request has no steps, only them.
 */
export function QuoteSteps({ status, actor, children }: { status: QuoteStatus; children?: React.ReactNode; /** The advisor's first name, when the reader is a person in copy and not the advisor. */ actor?: string }) {
  const done = stepsDone(status);
  if (done === null) return children;
  const finished = done >= QUOTE_STEPS.length;
  const current = Math.min(done, QUOTE_STEPS.length - 1);
  return (
    <div data-tour="quote-steps" className="rounded-lg bg-card p-5 shadow-card md:p-6">
      <p className="font-ui text-[16px] font-semibold text-ink sm:sr-only">
        {finished ? "All five steps are done" : `Step ${done} of ${QUOTE_STEPS.length} done: ${stepLabel(done - 1, status, true, actor)}`}
        {finished ? null : <span className="mt-0.5 block font-sans text-[15px] font-normal text-body">Next: {stepLabel(current, status, false, actor)}</span>}
      </p>
      <ol className="mt-3 grid grid-cols-5 gap-2 sm:mt-0 sm:gap-3">
        {QUOTE_STEPS.map((step, i) => {
          const isDone = i < done;
          const label = stepLabel(i, status, isDone, actor);
          const isCurrent = !finished && i === current;
          return (
            <li key={step} aria-current={isCurrent ? "step" : undefined} className="min-w-0">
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
      {children ? <div className="mt-5">{children}</div> : null}
    </div>
  );
}

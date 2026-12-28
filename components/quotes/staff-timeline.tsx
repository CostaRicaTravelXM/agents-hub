"use client";

import { useState } from "react";
import { Calculator, Check, ChevronDown, FilePenLine, FileText, Flag, HandCoins, Handshake, Inbox, Minus, Plane, type LucideIcon } from "lucide-react";
import type { TimelineStatus, TimelineStep } from "@/lib/hub/quote-timeline";
import { cn, formatDate } from "@/lib/utils";

export const STAGE_ICONS: Record<TimelineStatus, LucideIcon> = { request: Inbox, quoting: Calculator, quoted: FileText, renegotiating: FilePenLine, accepted: Handshake, deposit_paid: HandCoins, booked: Plane, completed: Flag };
const SAID = { done: "(done)", current: "", next: "(next)", later: "(not yet)", skipped: "(not needed)" } as const;

/**
 * The stage of a request as eight steps across the page: finished ones ticked
 * with their day, the current one dark. Pressing any other step moves the
 * request there (`onMove` asks what that step needs); Quoting only from Request. On a phone the line folds
 * to the current step; pressing it shows them all, one under the other.
 */
export function StaffTimeline({ steps, pending, onMove }: { steps: TimelineStep[]; /** The current step has not been told to the advisor yet. */ pending: boolean; onMove?: (to: TimelineStatus) => void }) {
  const [open, setOpen] = useState(false);
  const reached = steps.findLastIndex((s) => s.state === "current" || s.state === "done");
  const here = steps[reached];
  const Here = STAGE_ICONS[here.status];
  const day = (iso: string) => <time dateTime={iso}>{formatDate(iso, { month: "short", day: "numeric", timeZone: "America/Costa_Rica" })}</time>;
  return (
    <div data-tour="quote-stages" data-stage={here.status} data-stage-pending={pending || undefined}>
      <button type="button" aria-expanded={open} aria-controls="quote-stages" onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 text-left md:hidden">
        <span className="grid size-11 shrink-0 place-items-center rounded-pill bg-ink text-white">
          <Here aria-hidden className="size-5 stroke-[1.75]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-ui text-[17px] font-semibold text-ink">{here.label}</span>
          <span className="block text-[15px] text-body">{pending ? "Not sent yet" : `Step ${reached + 1} of ${steps.length}`}</span>
        </span>
        <span className="font-ui text-[15px] font-semibold text-link">{open ? "Hide" : "All steps"}</span>
        <ChevronDown aria-hidden className={cn("size-5 shrink-0 stroke-[1.75] text-muted transition-[rotate] duration-200 ease-standard", open && "rotate-180")} />
      </button>
      <ol id="quote-stages" aria-label="Stages" className={cn("md:grid md:grid-cols-8", open ? "mt-4 block border-t border-line pt-2" : "hidden")}>
        {steps.map((s, i) => {
          const current = s.state === "current";
          const Icon = s.state === "done" ? Check : s.state === "skipped" ? Minus : STAGE_ICONS[s.status];
          const body = (
            <>
              <span
                className={cn(
                  "relative z-10 grid size-11 shrink-0 place-items-center rounded-pill transition-colors duration-120 ease-standard",
                  s.state === "done" ? "bg-success text-white" : current ? "bg-ink text-white" : s.state === "next" ? "bg-card text-ink ring-2 ring-ink ring-inset" : "bg-sunken text-muted group-hover:text-ink",
                )}
              >
                <Icon aria-hidden className="size-5 stroke-[1.75]" />
              </span>
              <span className="min-w-0 md:mt-2 md:text-center">
                <span className={cn("block font-ui text-[15px]", s.state === "later" || s.state === "skipped" ? "text-muted group-hover:text-ink" : "font-semibold text-ink")}>{s.label}</span>
                <span className={cn("block text-[15px] tabular-nums", current && pending ? "font-semibold text-ink" : "text-muted")}>{current && pending ? "Not sent yet" : s.date ? day(s.date) : null}</span>
                <span className="sr-only"> {SAID[s.state]}</span>
              </span>
            </>
          );
          const box = "group flex min-h-14 w-full items-center gap-3 rounded-md py-1 text-left md:flex-col md:gap-0 md:px-1 md:py-2";
          return (
            // The line between two circles is green as far as the request has come.
            <li key={s.status} aria-current={current ? "step" : undefined} className={cn("relative md:before:absolute md:before:top-[29px] md:before:right-1/2 md:before:h-0.5 md:before:w-full md:first:before:hidden", i <= reached ? "md:before:bg-success" : "md:before:bg-line")}>
              {onMove && !current && (s.status !== "quoting" || s.state === "next") ? (
                <button type="button" onClick={() => onMove(s.status)} className={cn(box, "transition-colors duration-120 ease-standard hover:bg-sunken")}>
                  {body}
                </button>
              ) : (
                <div className={box}>{body}</div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

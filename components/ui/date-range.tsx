"use client";

import * as React from "react";
import { Popover as RPopover } from "radix-ui";
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** A calendar day as "2026-12-14". Plain strings: no time zone can move them. */
export type DayString = string;
export type DayRange = { from: DayString; to: DayString };

const pad = (n: number) => String(n).padStart(2, "0");
const toDay = (y: number, m: number, d: number): DayString => {
  const date = new Date(Date.UTC(y, m, d));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
};
const parts = (day: DayString) => day.split("-").map(Number) as [number, number, number];
const addDays = (day: DayString, n: number) => {
  const [y, m, d] = parts(day);
  return toDay(y, m - 1, d + n);
};
const utc = (day: DayString) => {
  const [y, m, d] = parts(day);
  return new Date(Date.UTC(y, m - 1, d));
};
const format = (day: DayString, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...opts }).format(utc(day));

/** "Dec 1, 2026" */
export const formatDayString = (day: DayString) => format(day, { month: "short", day: "numeric", year: "numeric" });

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * Picks a first and a last day from a calendar: select the first day, then the last.
 * Two months sit side by side on wide screens, one on a phone. Days after `max` cannot be chosen.
 */
export function DateRangePicker({
  value,
  onChange,
  max,
  id,
  className,
}: {
  value: DayRange | null;
  onChange: (range: DayRange) => void;
  /** The last day that can be chosen, usually today. */
  max: DayString;
  id?: string;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  // While choosing: the first day is set and the last is still to come.
  const [start, setStart] = React.useState<DayString | null>(null);
  const [hover, setHover] = React.useState<DayString | null>(null);
  const [maxY, maxM] = parts(max);
  // The month on the right; the one before it sits on the left.
  const [view, setView] = React.useState({ y: maxY, m: maxM - 1 });
  const grid = React.useRef<HTMLDivElement>(null);

  const openChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      const [y, m] = parts(value?.to ?? max);
      setView({ y, m: m - 1 });
      setStart(null);
      setHover(null);
    }
  };

  const pick = (day: DayString) => {
    if (!start || day < start) return void setStart(day);
    onChange({ from: start, to: day });
    setOpen(false);
  };

  const from = start ?? value?.from ?? null;
  const to = start ? (hover && hover >= start ? hover : null) : (value?.to ?? null);
  const atLatest = view.y === maxY && view.m === maxM - 1;
  const step = (n: number) => setView((v) => ({ y: new Date(Date.UTC(v.y, v.m + n, 1)).getUTCFullYear(), m: new Date(Date.UTC(v.y, v.m + n, 1)).getUTCMonth() }));

  const focusDay = (day: DayString) => grid.current?.querySelector<HTMLButtonElement>(`[data-day="${day}"]`)?.focus();
  const onKeyDown = (e: React.KeyboardEvent) => {
    const day = (e.target as HTMLElement).dataset?.day;
    const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!day || !move) return;
    e.preventDefault();
    const next = addDays(day, move);
    if (next > max) return;
    const [y, m] = parts(next);
    const first = toDay(view.y, view.m - 1, 1);
    const last = toDay(view.y, view.m + 1, 0);
    if (next < first) setView({ y: new Date(Date.UTC(y, m, 1)).getUTCFullYear(), m: new Date(Date.UTC(y, m, 1)).getUTCMonth() });
    else if (next > last) setView({ y, m: m - 1 });
    requestAnimationFrame(() => focusDay(next));
  };

  const month = (y: number, m: number, hideOnPhone: boolean) => {
    const first = new Date(Date.UTC(y, m, 1));
    const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const label = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(first);
    return (
      <div key={`${y}-${m}`} className={cn(hideOnPhone && "hidden sm:block")}>
        <p className="mb-2 text-center font-ui text-[16px] font-semibold text-ink" aria-live="polite">
          {label}
        </p>
        <div role="grid" aria-label={label} className="grid grid-cols-7">
          {WEEKDAYS.map((w, i) => (
            <span key={w} role="columnheader" aria-label={WEEKDAY_NAMES[i]} className="grid h-9 place-items-center text-[15px] text-muted">
              {w}
            </span>
          ))}
          {Array.from({ length: first.getUTCDay() }, (_, i) => (
            <span key={`blank-${i}`} />
          ))}
          {Array.from({ length: days }, (_, i) => {
            const day = toDay(y, m, i + 1);
            const disabled = day > max;
            const isFrom = day === from;
            const isTo = day === to;
            const between = Boolean(from && to && day > from && day < to);
            return (
              <button
                key={day}
                type="button"
                data-day={day}
                disabled={disabled}
                aria-label={`${formatDayString(day)}${isFrom ? ", first day" : isTo ? ", last day" : ""}`}
                aria-pressed={isFrom || isTo}
                onClick={() => pick(day)}
                onMouseEnter={() => setHover(day)}
                onFocus={() => setHover(day)}
                className={cn(
                  "grid size-11 place-items-center text-[15px] outline-none transition-colors duration-120 focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1",
                  between ? "rounded-none bg-sunken" : "rounded-pill",
                  isFrom || isTo ? "bg-ink font-semibold text-white" : "text-ink",
                  !isFrom && !isTo && !between && !disabled && "hover:bg-sunken",
                  disabled && "cursor-not-allowed text-muted line-through opacity-50",
                )}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const left = new Date(Date.UTC(view.y, view.m - 1, 1));

  return (
    <RPopover.Root open={open} onOpenChange={openChange}>
      <RPopover.Trigger asChild>
        <button
          id={id}
          type="button"
          className={cn(
            "flex min-h-12 w-full items-center gap-3 rounded-md border border-control bg-card px-4 py-2 text-left text-[16px] text-ink transition-colors duration-120 hover:border-ink",
            className,
          )}
        >
          <CalendarDays aria-hidden className="size-5 shrink-0 stroke-[1.75] text-muted" />
          {value ? (
            <span className="flex flex-wrap items-center gap-x-2">
              <span>{formatDayString(value.from)}</span>
              <ArrowRight aria-hidden className="size-4 stroke-[2] text-muted" />
              <span className="sr-only">to</span>
              <span>{formatDayString(value.to)}</span>
            </span>
          ) : (
            <span className="text-muted">Choose the first and the last day</span>
          )}
        </button>
      </RPopover.Trigger>
      <RPopover.Portal>
        <RPopover.Content
          align="start"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 rounded-lg bg-card p-4 shadow-raised data-[state=open]:animate-[xm-pop_120ms_var(--ease-standard)]"
        >
          <p className="mb-3 text-[15px] text-muted">{start ? `First day: ${formatDayString(start)}. Now choose the last day.` : "Choose the first day."}</p>
          <div className="relative" ref={grid} onKeyDown={onKeyDown} onMouseLeave={() => setHover(null)}>
            <button
              type="button"
              aria-label="Earlier months"
              onClick={() => step(-1)}
              className="absolute top-[-8px] left-0 grid size-11 place-items-center rounded-pill text-ink hover:bg-sunken"
            >
              <ChevronLeft aria-hidden className="size-5 stroke-[2]" />
            </button>
            <button
              type="button"
              aria-label="Later months"
              disabled={atLatest}
              onClick={() => step(1)}
              className="absolute top-[-8px] right-0 grid size-11 place-items-center rounded-pill text-ink hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight aria-hidden className="size-5 stroke-[2]" />
            </button>
            <div className="grid gap-6 sm:grid-cols-2">
              {month(left.getUTCFullYear(), left.getUTCMonth(), true)}
              {month(view.y, view.m, false)}
            </div>
          </div>
        </RPopover.Content>
      </RPopover.Portal>
    </RPopover.Root>
  );
}

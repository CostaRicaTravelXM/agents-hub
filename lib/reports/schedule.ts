/**
 * When each report goes out, and the dates it covers. No I/O: safe on the client.
 *
 * Reports close at 6 pm Costa Rica time (UTC-6 all year, no daylight saving):
 *   weekly       every chosen weekday
 *   semimonthly  the 15th and the last day of the month
 *   monthly      the last day of the month
 * A report covers everything since the previous close, so nothing falls between two reports.
 */
export const FREQUENCIES = ["weekly", "semimonthly", "monthly"] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export type Cadence = { frequency: Frequency; weekday: number };

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  weekly: "Every week",
  semimonthly: "Twice a month (the 15th and the last day)",
  monthly: "Every month (the last day)",
};
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const REPORT_TIME_ZONE = "America/Costa_Rica";
const OFFSET_HOURS = -6;
const CLOSE_HOUR = 18;
const HOUR = 3600_000;
const DAY = 24 * HOUR;

/** 6 pm Costa Rica on a calendar day, as a real instant. Day 0 is the last day of the month before. */
function closeOf(year: number, month: number, day: number) {
  return new Date(Date.UTC(year, month, day, CLOSE_HOUR - OFFSET_HOURS));
}

/** Every close around `now`, oldest first: far enough back and forward for last, previous and next. */
function closes(c: Cadence, now: Date): Date[] {
  const local = new Date(now.getTime() + OFFSET_HOURS * HOUR);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const out: Date[] = [];
  if (c.frequency === "weekly") {
    for (let d = -15; d <= 8; d++) {
      const day = closeOf(y, m, local.getUTCDate() + d);
      if (new Date(day.getTime() + OFFSET_HOURS * HOUR).getUTCDay() === c.weekday) out.push(day);
    }
  } else {
    for (let i = -2; i <= 2; i++) {
      if (c.frequency === "semimonthly") out.push(closeOf(y, m + i, 15));
      out.push(closeOf(y, m + i + 1, 0));
    }
  }
  return out.sort((a, b) => a.getTime() - b.getTime());
}

/** The most recent close at or before `now`. */
export function lastClose(c: Cadence, now: Date): Date {
  return closes(c, now).filter((d) => d.getTime() <= now.getTime()).at(-1)!;
}

/** The close before a given close: where that report's period starts. */
export function closeBefore(c: Cadence, close: Date): Date {
  return closes(c, close).filter((d) => d.getTime() < close.getTime()).at(-1)!;
}

/** The next close after `now`. */
export function nextClose(c: Cadence, now: Date): Date {
  return closes(c, now).find((d) => d.getTime() > now.getTime())!;
}

export type Period = { start: Date; end: Date };
/** A chosen first and last day, as "2026-12-01". */
export type DayRange = { from: string; to: string };
export type PeriodChoice = "current" | "last" | "all" | DayRange;

/** Where a report of everything starts: before anything happened in the Hub. */
const BEGINNING = new Date(0);
/** Everything since the Hub opened, up to `end`: what the first email of a report covers. */
export const everythingUpTo = (end: Date): Period => ({ start: BEGINNING, end });
export const isEverything = (p: Period) => p.start.getTime() === BEGINNING.getTime();

/** Today's calendar date in Costa Rica, as "2026-12-14". */
export function reportToday(now: Date): string {
  return new Date(now.getTime() + OFFSET_HOURS * HOUR).toISOString().slice(0, 10);
}

const DAY_STRING = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The period for a first and a last day chosen by hand. A report's day closes at 6 pm, so
 * "Dec 1 to Dec 15" is exactly what the automatic report for those days covers: from 6 pm
 * on Nov 30 to 6 pm on Dec 15. When the last day is today it runs up to now instead.
 * Null when the days are not real dates, are in the wrong order, reach past today or
 * span more than two years.
 */
export function customPeriod(range: DayRange, now: Date): Period | null {
  const a = DAY_STRING.exec(range.from);
  const b = DAY_STRING.exec(range.to);
  if (!a || !b) return null;
  const start = closeOf(+a[1], +a[2] - 1, +a[3] - 1);
  const lastClose = closeOf(+b[1], +b[2] - 1, +b[3]);
  // "2026-02-31" would roll over into March: refuse it instead of guessing.
  const sameDay = (d: Date, day: string) => new Date(d.getTime() + OFFSET_HOURS * HOUR).toISOString().slice(0, 10) === day;
  if (!sameDay(new Date(start.getTime() + DAY), range.from) || !sameDay(lastClose, range.to)) return null;
  const today = reportToday(now);
  if (range.from > range.to || range.to > today) return null;
  if (lastClose.getTime() - start.getTime() > 731 * DAY) return null;
  return { start, end: range.to === today ? now : lastClose };
}

/** The period a scheduled report covers when it closes at `close`. */
export function periodEndingAt(c: Cadence, close: Date): Period {
  return { start: closeBefore(c, close), end: close };
}

/** "current": since the last close, up to now. "last": the last finished period. Or the days chosen by hand. */
export function choosePeriod(c: Cadence, choice: PeriodChoice, now: Date): Period {
  if (typeof choice === "object") {
    const period = customPeriod(choice, now);
    if (!period) throw new Error("Choose a first and a last day, no later than today.");
    return period;
  }
  if (choice === "all") return everythingUpTo(now);
  const last = lastClose(c, now);
  return choice === "last" ? periodEndingAt(c, last) : { start: last, end: now };
}

/** The period an Admin address asks for: ?period=current, ?period=last, ?period=all or ?period=custom&from=…&to=…. Null when the chosen days are not valid. */
export function periodFromQuery(c: Cadence, query: URLSearchParams, now: Date): Period | null {
  if (query.get("period") === "custom") return customPeriod({ from: query.get("from") ?? "", to: query.get("to") ?? "" }, now);
  const choice = query.get("period");
  return choosePeriod(c, choice === "last" || choice === "all" ? choice : "current", now);
}

const dayFormat = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: REPORT_TIME_ZONE, ...opts });

/**
 * "Dec 1 – 15, 2026". A period starts at 6 pm, so its first full day is the day after;
 * a period that ends before its first full day began (a preview minutes after a close) shows that one day.
 */
export function periodLabel(p: Period): string {
  if (isEverything(p)) return `Everything up to ${formatDay(p.end)}`;
  const firstDay = new Date(Math.min(p.start.getTime() + DAY, Math.max(p.end.getTime(), p.start.getTime())));
  const parts = (d: Date) => Object.fromEntries(dayFormat({ month: "short", day: "numeric", year: "numeric" }).formatToParts(d).map((x) => [x.type, x.value]));
  const a = parts(firstDay);
  const b = parts(p.end);
  if (a.year !== b.year) return `${a.month} ${a.day}, ${a.year} – ${b.month} ${b.day}, ${b.year}`;
  if (a.month !== b.month) return `${a.month} ${a.day} – ${b.month} ${b.day}, ${b.year}`;
  if (a.day === b.day) return `${b.month} ${b.day}, ${b.year}`;
  return `${a.month} ${a.day} – ${b.day}, ${b.year}`;
}

/** "Tue, Dec 15" in Costa Rica time. */
export function formatClose(d: Date): string {
  return dayFormat({ weekday: "short", month: "short", day: "numeric" }).format(d);
}

/** "Dec 15, 2026" in Costa Rica time. */
export function formatDay(d: Date | string): string {
  return dayFormat({ month: "short", day: "numeric", year: "numeric" }).format(new Date(d));
}

export function cadenceLabel(c: Cadence): string {
  return c.frequency === "weekly" ? `Every ${WEEKDAYS[c.weekday]}` : c.frequency === "semimonthly" ? "The 15th and the last day of the month" : "The last day of the month";
}

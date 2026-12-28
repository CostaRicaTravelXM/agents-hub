/**
 * Dates on a quote, judged the same way everywhere (the form, the pages, the
 * server action and the database function hub_today_anywhere()).
 *
 * A day is only "past" once it is over everywhere on Earth. The last place
 * where a day ends is UTC-12, so "today" here is the date in UTC-12. That way
 * an advisor in the United States in the evening can still choose their own
 * today as a start date, and a quote valid until the 31st can be accepted for
 * as long as it is still the 31st anywhere.
 */
const HALF_DAY_MS = 12 * 60 * 60 * 1000;

/** The earliest date that is still "today" somewhere, as YYYY-MM-DD. */
export function todayAnywhere(now: Date = new Date()): string {
  return new Date(now.getTime() - HALF_DAY_MS).toISOString().slice(0, 10);
}

/** A start date an advisor may still choose: today anywhere on Earth, or later. */
export function isPastEverywhere(isoDate: string, now: Date = new Date()): boolean {
  return isoDate < todayAnywhere(now);
}

/** A quote with no valid-until date never expires. */
export function isQuoteExpired(validUntil: string | null | undefined, now: Date = new Date()): boolean {
  return Boolean(validUntil) && isPastEverywhere(validUntil!, now);
}

/** "January 31, 2027" for a YYYY-MM-DD date: the same on the server and in every browser. */
export function formatDay(isoDate: string): string {
  return new Date(`${isoDate.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

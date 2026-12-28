/**
 * The Hub's calendar is Costa Rica's (UTC-6 all year, no daylight saving): an
 * offer that ends "Dec 21" is on show until midnight there, not until 6pm when
 * the UTC day turns. Pure, so pages, actions and tests share it. The database
 * uses the same day in hub_today() (20261222000020_hub_costa_rica_dates.sql).
 */
const COSTA_RICA_OFFSET_MS = 6 * 60 * 60 * 1000;

/** Today in Costa Rica as YYYY-MM-DD, the format of a date column. */
export function hubToday(now: Date = new Date()): string {
  return new Date(now.getTime() - COSTA_RICA_OFFSET_MS).toISOString().slice(0, 10);
}

/** An offer is on show from the start of its first day to the end of its last day. */
export function offerIsCurrent(offer: { valid_from: string | null; valid_until: string | null }, today: string = hubToday()): boolean {
  return (!offer.valid_from || offer.valid_from <= today) && (!offer.valid_until || offer.valid_until >= today);
}

/** A dated FAM trip is listed through the day it starts. A trip with no date is not past. */
export function famTripIsPast(trip: { starts_on: string | null }, today: string = hubToday()): boolean {
  return Boolean(trip.starts_on && trip.starts_on < today);
}

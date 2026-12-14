/** Wording shared by the Admin tools. Sizes themselves come from formatBytes in lib/utils. */

/** Whole-percent reduction, floored so the claim is never generous. */
export function percentSaved(before: number, after: number): number {
  if (before <= 0) return 0;
  return Math.max(0, Math.floor((1 - after / before) * 100));
}

/** The file name a shrunk PDF is downloaded under. */
export function optimizedName(name: string): string {
  return `${name.replace(/\.pdf$/i, "")} (optimized).pdf`;
}

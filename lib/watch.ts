/** Which parts of a video were played, in seconds: [from, to]. Pure, so the skip and renewal cases are tested. */
export type Span = [number, number];

/** One entry per stretch, in order. A gap of half a second or less is the player's rounding, not a skip. */
export function joinSpans(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && from <= last[1] + 0.5) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/**
 * Share of the video really played, 0 to 100. The last second rarely registers
 * as played, so reaching the end completes a video that was watched through.
 * Jumping to the end does not.
 */
export function coveragePct(spans: Span[], duration: number, ended: boolean): number {
  if (!duration || !Number.isFinite(duration)) return 0;
  const seen = joinSpans(spans).reduce((sum, [from, to]) => sum + to - from, 0);
  const pct = Math.min(100, (seen / duration) * 100);
  return ended && (pct >= 97 || duration - seen <= 1.5) ? 100 : pct;
}

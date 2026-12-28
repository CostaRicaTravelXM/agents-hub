import { describe, expect, it } from "vitest";
import { coveragePct, joinSpans } from "@/lib/watch";

describe("how much of a video was watched", () => {
  it("counts what was played once, whatever the order", () => {
    expect(coveragePct([[0, 30]], 100, false)).toBe(30);
    expect(coveragePct([[50, 60], [0, 30], [20, 40]], 100, false)).toBe(50);
    expect(joinSpans([[10, 20], [0, 9.7]])).toEqual([[0, 20]]);
  });

  it("does not count a skip to the end", () => {
    // Dragged to the last seconds: the video has ended, but almost nothing was played.
    expect(coveragePct([[0, 5], [598, 600]], 600, true)).toBeCloseTo(1.17, 1);
    expect(coveragePct([[0, 2], [18, 20]], 20, true)).toBe(20);
    // Half of it before this visit, then a skip.
    expect(coveragePct([[0, 300], [599, 600]], 600, true)).toBeCloseTo(50.2, 1);
  });

  it("completes a video watched through, with its unregistered last second", () => {
    expect(coveragePct([[0, 599]], 600, true)).toBe(100);
    expect(coveragePct([[0, 19]], 20, true)).toBe(100);
    expect(coveragePct([[0, 599]], 600, false)).toBeLessThan(100);
  });

  it("keeps the part played before the link was renewed", () => {
    // The first half was played, the link was renewed (the browser forgets what it played), then the rest.
    const before = joinSpans([[0, 60], [0, 300]]);
    expect(coveragePct([...before, [300, 420]], 600, false)).toBe(70);
    // Renewed again later.
    const again = joinSpans([...before, [300, 420]]);
    expect(coveragePct([...again, [420, 599.2]], 600, true)).toBe(100);
    // A part that was skipped before the renewal stays skipped.
    expect(coveragePct([...joinSpans([[0, 100], [500, 510]]), [510, 600]], 600, true)).toBeCloseTo(33.3, 1);
  });

  it("is zero until the length is known", () => {
    expect(coveragePct([[0, 10]], Number.NaN, false)).toBe(0);
  });
});

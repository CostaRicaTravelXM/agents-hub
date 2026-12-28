"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { endTour, reachTourStep } from "@/app/actions/tours";
import { findAnchor } from "@/components/shell/tour-starter";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/toast";
import type { TourStep } from "@/lib/hub/tours";

const GAP = 12;
/** From here the card sits beside what it points at; below, it stays at the bottom of the screen. */
const WIDE = 1024;
const small = "inline-flex min-h-11 items-center font-ui text-[15px] font-semibold text-link hover:text-link-hover";

/** Inside something that stays put while the page scrolls (the menu, the bell, a bar). */
function isPinned(el: HTMLElement) {
  for (let e: HTMLElement | null = el; e; e = e.parentElement) if (/fixed|sticky/.test(getComputedStyle(e).position)) return true;
  return false;
}

/**
 * One step at a time over the page: what it is about stays lit, the rest dims.
 * A real modal <dialog>: the browser keeps the page behind it still and unread,
 * holds the keyboard in the card, closes on Escape and gives the focus back.
 */
export function TourCard({ name, title, steps, start, note }: { name: string; title: string; steps: TourStep[]; start: number; note?: boolean }) {
  const [at, setAt] = useState(start);
  const [open, setOpen] = useState(true);
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const light = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const id = useId();
  const step = steps[at];
  const last = at === steps.length - 1;

  useLayoutEffect(() => {
    const box = dialog.current;
    if (!open || !box) return;
    const top = window.scrollY;
    box.showModal();
    // The card itself, not a button: a key pressed as it appears does nothing.
    card.current?.focus({ preventScroll: true });
    return () => {
      box.close();
      document.documentElement.style.scrollPadding = "";
      document.body.style.paddingBottom = "";
      window.scrollTo({ top });
    };
  }, [open]);

  useLayoutEffect(() => {
    const box = card.current;
    const lit = light.current;
    if (!open || !box || !lit) return;
    const screen = () => ({ width: document.documentElement.clientWidth, height: window.innerHeight });
    /** How much of the bottom belongs to the bars of the page: the tabs, or the main action of a request. */
    const barsHeight = () => Math.max(0, ...[...document.querySelectorAll("[data-bottom-bar]")].map((b) => b.getBoundingClientRect()).filter((b) => b.height > 0).map((b) => screen().height - b.top));

    const place = () => {
      const { width, height } = screen();
      const target = findAnchor(step.at);
      const t = target?.getBoundingClientRect();
      const phone = width < WIDE;
      const h = box.offsetHeight;
      const w = box.offsetWidth;
      let bottom = height;
      if (phone) {
        const bars = barsHeight();
        box.style.left = `${(width - w) / 2}px`;
        box.style.top = "auto";
        box.style.bottom = bars ? `${bars + GAP}px` : `calc(${GAP}px + env(safe-area-inset-bottom))`;
        // Something under the card is one of the bars: it is lit where it is.
        if (t && t.top < box.getBoundingClientRect().top) bottom = box.getBoundingClientRect().top - GAP;
      } else if (t) {
        const spots = [
          { left: t.left, top: t.bottom + 2 * GAP, fits: t.bottom + 2 * GAP + h <= height - GAP },
          { left: t.left, top: t.top - 2 * GAP - h, fits: t.top - 2 * GAP - h >= GAP },
          { left: t.right + 2 * GAP, top: t.top, fits: t.right + 2 * GAP + w <= width - GAP },
          { left: t.left - 2 * GAP - w, top: t.top, fits: t.left - 2 * GAP - w >= GAP },
        ];
        // Something as tall as the page: its first part is lit, and the card goes under that.
        const spot = spots.find((s) => s.fits) ?? { left: t.left, top: height - GAP - h };
        if (!spots.some((s) => s.fits)) bottom = height - h - 3 * GAP;
        box.style.left = `${Math.max(GAP, Math.min(spot.left, width - w - GAP))}px`;
        box.style.top = `${Math.max(GAP, Math.min(spot.top, height - h - GAP))}px`;
      }
      if (!target || !t) return void (lit.style.cssText = "left:50%;top:0;width:0;height:0;border-width:0");
      const left = Math.max(4, t.left - 6);
      const top = Math.max(4, t.top - 6);
      Object.assign(lit.style, {
        left: `${left}px`,
        top: `${top}px`,
        width: `${Math.max(0, Math.min(width - 4, t.right + 6) - left)}px`,
        height: `${Math.max(0, Math.min(bottom - 4, t.bottom + 6) - top)}px`,
        borderRadius: `calc(${getComputedStyle(target).borderTopLeftRadius} + 6px)`,
        borderWidth: "",
      });
    };

    box.scrollTop = 0;
    const target = findAnchor(step.at);
    if (target && !isPinned(target)) {
      const { width, height } = screen();
      const taken = box.offsetHeight + 4 * GAP + (width < WIDE ? barsHeight() : 0);
      // On a phone the last thing on a page can also come up above the card.
      if (width < WIDE) document.body.style.paddingBottom = `${taken}px`;
      document.documentElement.style.scrollPadding = `84px 0 ${taken}px`;
      // At once: a scroll still under way when the next step comes would be lost.
      target.scrollIntoView({ block: target.offsetHeight > height - 84 - taken ? "start" : "nearest", inline: "nearest" });
    }
    place();
    // The page behind may still move: pictures arrive, the phone turns, the page scrolls.
    const watch = new ResizeObserver(place);
    watch.observe(document.body);
    watch.observe(box);
    window.addEventListener("scroll", place, { capture: true, passive: true });
    window.addEventListener("resize", place);
    document.addEventListener("animationend", place);
    return () => {
      watch.disconnect();
      window.removeEventListener("scroll", place, { capture: true });
      window.removeEventListener("resize", place);
      document.removeEventListener("animationend", place);
    };
  }, [step.at, open]);

  const go = (to: number) => {
    setAt(to);
    if (to > at) void reachTourStep(name, steps[to].at).catch(() => {});
    // "Back" leaves the card on the first step; the keyboard moves on to "Next".
    if (to === 0) next.current?.focus();
  };
  const end = async (how: "finished" | "skipped" | "skipped-all") => {
    // While it is still on the page: that is when the browser gives the focus back.
    dialog.current?.close();
    setOpen(false);
    const saved = await endTour(name, note ? "read" : how).catch(() => false);
    if (saved && how === "skipped-all") notify.info("No more tours", { description: "To see them again, press “Show me around again”." });
  };

  if (!open) return null;
  return (
    <dialog
      ref={dialog}
      // Said out loud for the shortcuts of the page (Ctrl K), which look for it before they open something.
      role="dialog"
      data-tour-card={name}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onCancel={() => void end("skipped")}
      className="fixed inset-0 m-0 size-full max-h-none max-w-none animate-[xm-fade_200ms_var(--ease-standard)] overflow-hidden bg-transparent p-0 backdrop:bg-transparent"
    >
      <div ref={light} data-tour-light aria-hidden className="pointer-events-none absolute border-2 border-white shadow-[0_0_0_200vmax_rgba(29,26,24,0.5)]" />
      <div ref={card} tabIndex={-1} className="absolute max-h-[60dvh] w-[min(420px,calc(100vw-24px))] overflow-y-auto rounded-lg bg-card p-4 shadow-raised outline-none sm:p-5">
        <div className="flex items-baseline justify-between gap-3 text-[15px] text-muted">
          <h2 id={`${id}-title`} className="font-ui font-semibold text-muted">
            {note ? `New in ${title}` : title}
          </h2>
          {note ? null : (
            <p className="shrink-0 tabular-nums">
              {at + 1} of {steps.length}
            </p>
          )}
        </div>
        <p id={`${id}-text`} aria-live="polite" className="mt-1.5 text-[18px] leading-[1.45] font-medium text-ink">
          {step.text}
        </p>
        {/* With very large text the card scrolls inside, and these stay in sight. */}
        <div className="sticky bottom-0 mt-3 flex flex-wrap gap-2 bg-card py-1 shadow-[0_20px_0_var(--color-card)]">
          {at > 0 ? (
            <Button variant="secondary" className="flex-1" onClick={() => go(at - 1)}>
              Back
            </Button>
          ) : null}
          <Button ref={next} className="flex-1" onClick={() => (last ? void end("finished") : go(at + 1))}>
            {note ? "Got it" : last ? "Done" : "Next"}
          </Button>
        </div>
        {note ? null : (
          <div className="relative mt-2 -mb-1 flex flex-wrap justify-between gap-x-4">
            <button type="button" className={small} onClick={() => void end("skipped")}>
              Skip this tour
            </button>
            <button type="button" className={small} onClick={() => void end("skipped-all")}>
              Skip all tours
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}

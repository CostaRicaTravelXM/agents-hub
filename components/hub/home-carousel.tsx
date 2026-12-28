"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pause, Play } from "lucide-react";
import { HomeBanner } from "@/components/hub/home-banner";
import { slideLabel, type HomeSlide } from "@/lib/hub/home";
import { cn } from "@/lib/utils";

/* What the browser knows and React does not: reduced motion, and whether the tab is in front. */
const REDUCED = "(prefers-reduced-motion: reduce)";
const watchReduced = (notify: () => void) => {
  const mq = window.matchMedia(REDUCED);
  mq.addEventListener("change", notify);
  return () => mq.removeEventListener("change", notify);
};
const noWatch = () => () => {};
const watchHidden = (notify: () => void) => {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
};

/** A swipe counts when the finger went a fifth of the banner, or was quick (px per ms). */
const SWIPE_SHARE = 0.2;
const SWIPE_SPEED = 0.11;
/** A little longer than the slide's 340ms, for the one case its `transitionend` never comes. */
const SETTLE_MS = 500;

type Dir = 1 | -1;
type Motion = {
  /** The slide on show, by its place in the list Admin saved. */
  active: number;
  /** Which side the slide on show came in from: 1 from the right, -1 from the left. */
  dir: Dir;
  /** Slides on their way out, and the side each one leaves by. */
  leaving: Record<number, Dir>;
  /** While a finger drags: the neighbour that shows beside the slide, and on which side. */
  peek: { id: number; side: Dir } | null;
};

/**
 * The top banner on Home when it has slides (Admin > Home).
 *
 * - One slide is a plain banner. Two or more change on their own every `seconds`.
 * - They wait while the pointer is over the banner, while the keyboard is inside
 *   it, while the tab is in the background, and after "Pause" is pressed.
 * - Dots jump to a slide; a finger swipes left or right; the arrow keys step
 *   when the keyboard is inside.
 * - With "reduce motion" on, nothing moves on its own and a change is a plain swap.
 * - Only the first picture is in the page from the start. The neighbours of the
 *   slide on show are fetched once it has loaded. A picture that cannot be loaded
 *   takes its slide out; with none left the banner's room goes back to the page.
 */
export function HomeCarousel({
  slides,
  seconds,
  withRight = false,
  countClicks = false,
  onEmpty,
  className,
}: {
  slides: HomeSlide[];
  seconds: number;
  withRight?: boolean;
  countClicks?: boolean;
  /** Told when no slide can be shown. */
  onEmpty?: () => void;
  className?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [broken, setBroken] = useState<number[]>([]);
  const [loaded, setLoaded] = useState<number[]>([]);
  const [motion, setMotion] = useState<Motion>({ active: 0, dir: 1, leaving: {}, peek: null });
  // False on the server and for the first paint, so the first slide is simply there; later ones slide in.
  const ready = useSyncExternalStore(noWatch, () => true, () => false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [stopped, setStopped] = useState(false);
  const reduced = useSyncExternalStore(watchReduced, () => window.matchMedia(REDUCED).matches, () => false);
  const hidden = useSyncExternalStore(watchHidden, () => document.hidden, () => false);

  const shown = slides.map((slide, id) => ({ ...slide, id })).filter((s) => !broken.includes(s.id));
  const count = shown.length;
  // The slide on show; if its picture just failed, the one that took its place.
  const at = Math.max(0, shown.findIndex((s) => s.id === motion.active));
  const activeId = shown[at]?.id ?? -1;
  const idAt = (i: number) => shown[(i + count) % count].id;

  useEffect(() => {
    if (count === 0) onEmpty?.();
    // Only when the last slide goes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  const go = useCallback(
    (to: number, dir: Dir) => {
      setMotion((m) => {
        if (to === m.active) return { ...m, peek: null };
        const leaving = { ...m.leaving };
        delete leaving[to];
        // With reduced motion the old slide is simply gone: nothing travels.
        if (!window.matchMedia(REDUCED).matches) leaving[m.active] = dir;
        return { active: to, dir, leaving, peek: null };
      });
    },
    [],
  );
  const step = (dir: Dir) => count > 1 && go(idAt(at + dir), dir);
  const settle = (id: number) =>
    setMotion((m) => {
      if (!(id in m.leaving)) return m;
      const leaving = { ...m.leaving };
      delete leaving[id];
      return { ...m, leaving };
    });

  // A slide that left is put away when its move ends, or a moment later if the browser never says so.
  const leavingIds = Object.keys(motion.leaving).join(",");
  useEffect(() => {
    if (!leavingIds) return;
    const timer = setTimeout(() => setMotion((m) => (Object.keys(m.leaving).length ? { ...m, leaving: {} } : m)), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [leavingIds]);

  // The slides change on their own, unless something says wait.
  const waiting = count < 2 || reduced || hidden || hovered || focused || dragging || stopped;
  useEffect(() => {
    if (waiting) return;
    const next = shown[(at + 1) % count].id;
    const timer = setTimeout(() => go(next, 1), seconds * 1000);
    return () => clearTimeout(timer);
    // `shown` is derived from the three values listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, activeId, count, seconds, go]);

  // After an arrow key the keyboard stays on the banner: on the new slide's link, or on its dot.
  const refocus = useRef<"slide" | "dot" | null>(null);
  useEffect(() => {
    const want = refocus.current;
    refocus.current = null;
    const el = root.current;
    if (!want || !el) return;
    const dot = el.querySelector<HTMLElement>('[data-slide-dot][aria-current="true"]');
    const link = want === "slide" ? el.querySelector<HTMLElement>('[data-slide][data-state="active"] a') : null;
    (link ?? dot)?.focus({ preventScroll: true });
  }, [activeId]);

  /* ---- swipe: the slide follows the finger, then goes on or comes back */
  const touch = useRef<{ pointer: number; x: number; y: number; at: number; dx: number; locked: boolean } | null>(null);
  const swallowClick = useRef(false);
  const setDrag = (dx: number | null) => {
    const el = root.current;
    if (!el) return;
    if (dx === null) {
      el.style.removeProperty("--xm-drag");
      el.removeAttribute("data-dragging");
    } else {
      el.style.setProperty("--xm-drag", `${dx}px`);
      el.setAttribute("data-dragging", "");
    }
  };
  const endTouch = (finish: boolean, now: number) => {
    const t = touch.current;
    touch.current = null;
    if (!t?.locked) return;
    const width = root.current?.clientWidth ?? 1;
    const speed = Math.abs(t.dx) / Math.max(1, now - t.at);
    const far = Math.abs(t.dx) > width * SWIPE_SHARE || (speed > SWIPE_SPEED && Math.abs(t.dx) > 12);
    setDrag(null);
    setDragging(false);
    if (finish && far) {
      const dir: Dir = t.dx < 0 ? 1 : -1;
      go(idAt(at + dir), dir);
    } else {
      // Back where it was. The neighbour that peeked in slides out again, then is put away.
      setTimeout(() => setMotion((m) => (m.peek ? { ...m, peek: null } : m)), SETTLE_MS);
    }
    swallowClick.current = true;
    setTimeout(() => (swallowClick.current = false), 0);
  };

  if (count === 0) return null;
  if (count === 1) {
    const only = shown[0];
    return (
      <HomeBanner
        key={only.id}
        data-home-banner="top"
        slot="top"
        imageKey={only.image_key}
        link={only.link}
        label={slideLabel(1, 1)}
        withRight={withRight}
        preload={only.id === 0}
        eager
        countClicks={countClicks}
        onBroken={() => setBroken((b) => [...b, only.id])}
        className={className}
      />
    );
  }

  // Pictures in the page: the slide on show, and its two neighbours once it has loaded.
  const near = loaded.includes(activeId) ? [idAt(at - 1), idAt(at + 1)] : [];
  const state = (id: number) => (id === activeId ? "active" : motion.peek?.id === id ? (motion.peek.side === 1 ? "peek-next" : "peek-prev") : id in motion.leaving ? "leaving" : "idle");

  return (
    <div
      ref={root}
      data-home-banner="top"
      data-home-carousel
      data-ready={ready ? "" : undefined}
      data-waiting={waiting ? "" : undefined}
      role="region"
      aria-roledescription="carousel"
      aria-label="Promotions"
      className={cn("xm-carousel relative overflow-hidden bg-sunken", className)}
      onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && setHovered(false)}
      // Only the keyboard holds the slides: a dot clicked with the mouse does not.
      onFocus={(e) => setFocused(e.target.matches(":focus-visible"))}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocused(false)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        const from = document.activeElement;
        refocus.current = from instanceof HTMLElement && from.hasAttribute("data-slide-dot") ? "dot" : from instanceof HTMLElement && from.closest("[data-pause]") ? null : "slide";
        step(e.key === "ArrowRight" ? 1 : -1);
      }}
      onPointerDown={(e) => {
        // A finger or a pen. One at a time: a second finger does not take the slide away from the first.
        if (e.pointerType === "mouse" || touch.current || (e.target as HTMLElement).closest("[data-controls]")) return;
        touch.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, dx: 0, locked: false };
      }}
      onPointerMove={(e) => {
        const t = touch.current;
        if (!t || t.pointer !== e.pointerId) return;
        const dx = e.clientX - t.x;
        const dy = e.clientY - t.y;
        if (!t.locked) {
          if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) return void (touch.current = null); // The page is scrolling.
          if (Math.abs(dx) < 8) return;
          t.locked = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
        }
        t.dx = dx;
        setDrag(dx);
        const side: Dir = dx < 0 ? 1 : -1;
        const id = idAt(at + side);
        if (motion.peek?.id !== id || motion.peek.side !== side) setMotion((m) => ({ ...m, peek: { id, side } }));
      }}
      onPointerUp={(e) => touch.current?.pointer === e.pointerId && endTouch(true, e.timeStamp)}
      onPointerCancel={(e) => touch.current?.pointer === e.pointerId && endTouch(false, e.timeStamp)}
      onClickCapture={(e) => {
        // The end of a swipe is not a click on the slide's link.
        if (!swallowClick.current) return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {shown.map((s, i) => {
        const st = state(s.id);
        const inPage = s.id === activeId || st !== "idle" || near.includes(s.id) || loaded.includes(s.id);
        return (
          <div
            key={s.id}
            data-slide={i + 1}
            data-state={st}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${count}`}
            className="xm-carousel__slide"
            style={{ "--xm-dir": st === "leaving" ? motion.leaving[s.id] : motion.dir } as React.CSSProperties}
            onTransitionEnd={(e) => e.target === e.currentTarget && st === "leaving" && settle(s.id)}
          >
            {inPage ? (
              <HomeBanner
                slot="top"
                imageKey={s.image_key}
                link={s.link}
                label={slideLabel(i + 1, count)}
                withRight={withRight}
                preload={s.id === 0}
                eager
                countClicks={countClicks}
                onBroken={() => setBroken((b) => (b.includes(s.id) ? b : [...b, s.id]))}
                onLoaded={() => setLoaded((l) => (l.includes(s.id) ? l : [...l, s.id]))}
                className="size-full"
              />
            ) : null}
          </div>
        );
      })}

      {/* The dots sit on a dark pill so they read on any picture. Each one is 44px tall to the finger. */}
      <div data-controls className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center">
        <div className="pointer-events-auto relative flex h-11 items-center px-1.5">
          <span aria-hidden className="absolute inset-x-0 top-1/2 h-6 -translate-y-1/2 rounded-pill bg-ink/70" />
          {shown.map((s, i) => (
            <button
              key={s.id}
              type="button"
              data-slide-dot={i + 1}
              aria-label={`Show promotion ${i + 1} of ${count}`}
              aria-current={s.id === activeId ? "true" : undefined}
              onClick={() => go(s.id, i > at ? 1 : -1)}
              className="group/dot relative grid h-11 w-7 place-items-center rounded-pill focus-visible:outline-white"
            >
              <span
                aria-hidden
                className={cn(
                  "h-2 rounded-pill transition-[width,background-color] duration-200 ease-standard",
                  s.id === activeId ? "w-5 bg-white" : "w-2 bg-white/70 group-hover/dot:bg-white",
                )}
              />
            </button>
          ))}
          {reduced ? null : (
            <button
              type="button"
              data-pause
              aria-label={stopped ? "Play the slides" : "Pause the slides"}
              onClick={() => setStopped((v) => !v)}
              className="relative grid h-11 w-7 place-items-center rounded-pill text-white focus-visible:outline-white"
            >
              {stopped ? <Play aria-hidden className="size-3 fill-current" /> : <Pause aria-hidden className="size-3 fill-current" />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

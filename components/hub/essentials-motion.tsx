"use client";

import { useEffect, useRef } from "react";

/** Delays for items that enter together (one row of cards). The gaps shrink; a fourth item arrives with the third. */
const STAGGER_MS = [0, 50, 90];

/**
 * The quiet motion of Travel Essentials, added on top of pages that work without it:
 *
 * - Links to a part of the same page ("#general", "#part-2") glide there instead of
 *   jumping, and the heading they point at takes focus. From the keyboard, or with
 *   reduced motion, the jump stays instant.
 * - Elements marked `data-reveal` that start below the screen fade up once as they
 *   are reached. The hidden state is only ever set here, so with scripts off or slow
 *   everything is simply visible.
 * - Inside `nav[data-toc]`, the link to the part being read gets `aria-current="location"`.
 */
export function EssentialsMotion({ children, className }: { children: React.ReactNode; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

    /* ---- Scroll reveal ---- */
    const items = reduce.matches ? [] : Array.from(el.querySelectorAll<HTMLElement>("[data-reveal]"));
    const pending = new Set<HTMLElement>();
    let revealer: IntersectionObserver | null = null;

    const settle = (item: HTMLElement) => {
      item.style.transitionDelay = "";
      delete item.dataset.revealState;
    };
    /** Shows an item with no motion: it was passed over, or reached some other way than scrolling. */
    const showNow = (item: HTMLElement) => {
      pending.delete(item);
      revealer?.unobserve(item);
      settle(item);
    };
    const reveal = (item: HTMLElement, delay: number) => {
      pending.delete(item);
      revealer?.unobserve(item);
      if (delay) item.style.transitionDelay = `${delay}ms`;
      const done = (e: TransitionEvent) => {
        if (e.target !== item) return;
        item.removeEventListener("transitionend", done);
        settle(item);
      };
      item.addEventListener("transitionend", done);
      item.dataset.revealState = "in";
    };

    const fold = window.innerHeight;
    for (const item of items) {
      if (item.getBoundingClientRect().top >= fold) {
        item.dataset.revealState = "pending";
        pending.add(item);
      }
    }
    if (pending.size) {
      revealer = new IntersectionObserver(
        (entries) => {
          const entering = entries.filter((e) => e.isIntersecting && pending.has(e.target as HTMLElement)).map((e) => e.target as HTMLElement);
          if (entering.length) {
            // Anything earlier on the page that a fast scroll skipped is shown at once.
            for (const item of items.slice(0, items.indexOf(entering[0]))) if (pending.has(item)) showNow(item);
            entering.forEach((item, i) => reveal(item, STAGGER_MS[Math.min(i, STAGGER_MS.length - 1)]));
          }
          for (const e of entries) {
            const item = e.target as HTMLElement;
            if (item === end.current) {
              // The end of the page is on screen: nothing may stay hidden.
              if (e.isIntersecting) for (const left of Array.from(pending)) showNow(left);
            } else if (!e.isIntersecting && pending.has(item) && e.boundingClientRect.bottom < 0) showNow(item);
          }
        },
        { rootMargin: "0px 0px -6% 0px" },
      );
      for (const item of pending) revealer.observe(item);
      if (end.current) revealer.observe(end.current);
    }
    // Reached with Tab, or by a link to a heading inside it.
    const onFocusIn = (e: FocusEvent) => {
      const item = (e.target as Element | null)?.closest<HTMLElement>('[data-reveal-state="pending"]');
      if (item) showNow(item);
    };
    el.addEventListener("focusin", onFocusIn);

    /* ---- "In this guide": mark the part being read ---- */
    const tocLinks = Array.from(el.querySelectorAll<HTMLAnchorElement>('nav[data-toc] a[href^="#"]'));
    const parts = tocLinks.map((link) => document.getElementById(decodeURIComponent(link.hash.slice(1)))).filter((p): p is HTMLElement => !!p);
    let spy: IntersectionObserver | null = null;
    let locked = false;
    let unlockTimer: ReturnType<typeof setTimeout> | undefined;
    const mark = (id: string | null) => {
      for (const link of tocLinks) {
        if (id && link.hash === `#${id}`) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      }
    };
    const readPosition = () => {
      if (locked || !parts.length) return;
      const line = window.innerHeight * 0.35;
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      let current: HTMLElement | null = null;
      for (const part of parts) if (part.getBoundingClientRect().top <= line) current = part;
      mark(atEnd ? parts[parts.length - 1].id : (current?.id ?? null));
    };
    const unlock = () => {
      clearTimeout(unlockTimer);
      locked = false;
      readPosition();
    };
    if (parts.length) {
      spy = new IntersectionObserver(readPosition, { rootMargin: "0px 0px -65% 0px" });
      for (const part of parts) spy.observe(part);
      if (end.current) spy.observe(end.current);
      window.addEventListener("scrollend", unlock);
    }

    /* ---- Soft scroll for links inside the page ---- */
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest<HTMLAnchorElement>('a[href^="#"]');
      if (!link || !el.contains(link)) return;
      const id = decodeURIComponent(link.hash.slice(1));
      const target = id ? document.getElementById(id) : null;
      if (!target) return;
      e.preventDefault();

      // Enter on a link (detail 0) jumps: motion follows the pointer, not the keyboard.
      const glide = !reduce.matches && e.detail > 0;
      if (tocLinks.includes(link)) {
        // Mark the destination now, so the marker does not step through every part on the way.
        mark(id);
        locked = true;
        clearTimeout(unlockTimer);
        unlockTimer = setTimeout(unlock, glide ? 1500 : 100);
      }
      // Screen readers and the Tab key continue from the heading that was asked for.
      // Focus comes first: it settles a destination still waiting to be revealed, so the scroll lands exactly.
      const named = link.dataset.focus ? document.getElementById(link.dataset.focus) : null;
      const heading = named ?? (/^H[1-6]$/.test(target.tagName) ? target : (target.querySelector<HTMLElement>("h1, h2, h3") ?? target));
      if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });

      target.scrollIntoView({ behavior: glide ? "smooth" : "auto", block: "start" });
      if (window.location.hash !== `#${id}`) window.history.pushState(null, "", `#${id}`);
    };
    el.addEventListener("click", onClick);
    // Says the listeners are in place (the tests wait for it; nothing is styled by it).
    el.dataset.motion = "on";

    return () => {
      delete el.dataset.motion;
      el.removeEventListener("click", onClick);
      el.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("scrollend", unlock);
      clearTimeout(unlockTimer);
      revealer?.disconnect();
      spy?.disconnect();
      for (const item of items) settle(item);
    };
  }, []);

  return (
    <div ref={root} className={className}>
      {children}
      <div ref={end} aria-hidden />
    </div>
  );
}

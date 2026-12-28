"use client";

import { useEffect, useState } from "react";
import { startTour } from "@/app/actions/tours";
import type { TourStep } from "@/lib/hub/tours";
import type { TourCard } from "@/components/shell/tour-card";

/** The part of the page a step points at: the first one with this name that is really on screen (a phone and a desktop may each have their own). */
export function findAnchor(at: string) {
  return [...document.querySelectorAll<HTMLElement>(`[data-tour="${at}"]`)].find((el) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  });
}

const OPEN = '[role="dialog"], [role="alertdialog"], [role="menu"], dialog[open]';
/** Waits until no dialog or menu is open. */
function nothingOpen() {
  return new Promise<void>((resolve) => {
    if (!document.querySelector(OPEN)) return resolve();
    const watch = new MutationObserver(() => {
      if (document.querySelector(OPEN)) return;
      watch.disconnect();
      resolve();
    });
    watch.observe(document.body, { childList: true, subtree: true });
  });
}

type Props = { name: string; title: string; steps: TourStep[]; /** Where they left it last time. */ from: string | null; /** One step about something new. */ note?: boolean };

/** Decides, once the page is there, if the tour can run, and only then loads it. */
export function TourStarter({ name, title, steps, from, note }: Props) {
  const [ready, setReady] = useState<{ Card: typeof TourCard; steps: TourStep[]; start: number } | null>(null);

  useEffect(() => {
    let gone = false;
    const begin = async () => {
      await nothingOpen();
      if (gone) return;
      const here = steps.filter((s) => findAnchor(s.at));
      if (!here.length) return;
      const start = Math.max(0, here.findIndex((s) => s.at === from));
      const [{ TourCard: Card }, due] = await Promise.all([import("@/components/shell/tour-card"), startTour(name, here[start].at)]);
      if (!due) return;
      await nothingOpen();
      if (!gone) setReady({ Card, steps: here, start });
    };
    // A moment for the page to settle and be seen first. Offline, there is simply no tour.
    const timer = setTimeout(() => void begin().catch(() => {}), 500);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
    // Once per visit to the page: a refresh of the page behind it does not start it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return ready ? <ready.Card name={name} title={title} steps={ready.steps} start={ready.start} note={note} /> : null;
}

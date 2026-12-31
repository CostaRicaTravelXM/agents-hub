"use client";

import { useState } from "react";
import { HomeBanner } from "@/components/hub/home-banner";
import { HomeCarousel } from "@/components/hub/home-carousel";
import { bannerShows, slideLabel, type HomeBanner as Banner, type HomeSlide } from "@/lib/hub/home";
import { cn } from "@/lib/utils";

/**
 * Home's frame: the banner across the top, the page itself, and the banner down
 * the right edge.
 *
 * - The top banner is part of the page and scrolls away with it. Below 1024px it
 *   runs edge to edge at the very top; from 1024px it sits under the strip that
 *   holds the bell and the account button (72px). It shows the slides Admin
 *   chose, one at a time (components/hub/home-carousel.tsx).
 * - The right banner is fixed to the window from 1280px: it starts level with
 *   the top banner, ends 20px above the bottom, and does not move when the page
 *   scrolls. The page keeps clear of it with padding, so it never covers
 *   anything. Below 1280px there is no room beside the sidebar and it is not shown.
 * - On a low screen (under 860px, "short") that slot would be wide and stubby, so the
 *   banner is slimmer there (--slim) and keeps its whole 1:4 shape, taller than the
 *   window: it scrolls with the page until its end shows, and then stays.
 * - With no banner, or pictures that fail to load, Home is exactly the page it
 *   was: no empty slot and no reserved column.
 */
export function HomeFrame({
  slides,
  seconds,
  right,
  countClicks,
  children,
}: {
  /** The slides advisors see today: the ones past their "Show until" day are already left out. */
  slides: HomeSlide[];
  seconds: number;
  right: Banner;
  /** Clicks on a banner that is a link are counted for advisors, not for the team. */
  countClicks: boolean;
  children: React.ReactNode;
}) {
  const [topEmpty, setTopEmpty] = useState(false);
  const [rightBroken, setRightBroken] = useState(false);
  const showTop = slides.length > 0 && !topEmpty;
  const showRight = bannerShows(right) && !rightBroken;

  return (
    <div
      data-home-frame
      data-top-banner={showTop ? "" : undefined}
      data-right-banner={showRight ? "" : undefined}
      // 260 or 300px of banner and 20px to the window edge. The page's own 32px gutter is the air between them.
      className={cn(
        "group/home relative [--slim:clamp(180px,15vw,230px)]",
        // Low screens: room for the slim banner, and never a page shorter than it.
        showRight && "xl:pr-[280px] 2xl:pr-[320px] short:xl:min-h-[calc(92px+4*var(--slim))] short:xl:pr-[calc(20px+var(--slim))]",
      )}
    >
      {showTop ? (
        // Never wider than 1920px, so the crop stays inside the safe zone on very wide screens.
        // When the yellow "complete your profile" bar (a link placed just before <main>) is above Home it
        // has already cleared the bell, so the strip is shorter and both banners still start level.
        <div className="mx-auto max-w-[1984px] lg:px-8 lg:pt-[72px] lg:[a+main_&]:pt-6">
          <HomeCarousel
            slides={slides}
            seconds={seconds}
            withRight={showRight}
            countClicks={countClicks}
            onEmpty={() => setTopEmpty(true)}
            // A quarter as tall as it is wide, never under 120px or over 240px.
            className="xm-reveal aspect-[4/1] max-h-60 min-h-[120px] w-full lg:rounded-lg"
          />
        </div>
      ) : null}
      {children}
      {showRight && right.image_key ? (
        <div className="fixed top-[72px] right-5 bottom-5 z-10 hidden w-[260px] xl:block 2xl:w-[300px] short:absolute short:w-(--slim) short:[a+main_&]:top-6">
          <HomeBanner
            data-home-banner="right"
            slot="right"
            imageKey={right.image_key}
            link={right.link}
            label={slideLabel(1, 1)}
            countClicks={countClicks}
            onBroken={() => setRightBroken(true)}
            className="xm-reveal h-full w-full rounded-lg short:sticky short:top-[min(72px,calc(100dvh-20px-4*var(--slim)))] short:aspect-[1/4] short:h-auto"
          />
        </div>
      ) : null}
    </div>
  );
}

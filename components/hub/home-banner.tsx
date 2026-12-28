"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { isInternalLink, type BannerSlot } from "@/lib/hub/home";
import { mediaUrl } from "@/lib/media";
import { cn } from "@/lib/utils";

/**
 * The top banner's width beside the sidebar (296px), the page gutters and, from
 * 1280px, the right banner. Only a hint for which file size to fetch.
 */
const SIZES: Record<BannerSlot, (withRight: boolean) => string> = {
  top: (withRight) =>
    withRight
      ? "(min-width: 1536px) calc(100vw - 680px), (min-width: 1280px) calc(100vw - 640px), (min-width: 1024px) calc(100vw - 360px), 100vw"
      : "(min-width: 1024px) calc(100vw - 360px), 100vw",
  right: () => "(min-width: 1536px) 300px, 260px",
};

/**
 * Tells the Hub that an advisor clicked a banner. Handed to the browser to send
 * on its own (sendBeacon), so the click goes where it was going without waiting.
 */
function countBannerClick(slot: BannerSlot, key: string) {
  try {
    const data = JSON.stringify({ slot, key });
    if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon("/api/hub/home-click", data)) return;
    void fetch("/api/hub/home-click", { method: "POST", body: data, keepalive: true }).catch(() => {});
  } catch {
    // Counting never gets in the way of the link.
  }
}

/**
 * One banner picture on Home, chosen in Admin > Home: the right banner, the top
 * banner when it has a single slide, or one slide of the carousel. The picture
 * fills its slot and is cropped around its centre (`object-fit: cover`), so one
 * file works on every screen. The slot's size comes from CSS alone, so nothing
 * moves when the picture arrives. A picture that fails to load renders nothing
 * and tells its parent: no broken-image icon, no empty box.
 *
 * With a link it is a link named `label` (there is no description box in Admin);
 * without one it is decoration, with an empty alt.
 */
export function HomeBanner({
  slot,
  imageKey,
  link,
  label,
  withRight = false,
  preload = false,
  eager = false,
  countClicks = false,
  onBroken,
  onLoaded,
  className,
  ...rest
}: {
  slot: BannerSlot;
  imageKey: string;
  link: string | null;
  /** What a screen reader calls the link, such as "Promotion 2 of 4". */
  label: string;
  withRight?: boolean;
  /** Only the first picture advisors see is fetched ahead of the rest of the page. */
  preload?: boolean;
  /** For a slide waiting off screen: fetched as soon as it is placed, so it is ready when its turn comes. */
  eager?: boolean;
  countClicks?: boolean;
  /** Told when the picture cannot be shown, so the page can give its room back. */
  onBroken?: () => void;
  onLoaded?: () => void;
  className?: string;
  "data-home-banner"?: BannerSlot;
}) {
  const src = mediaUrl(imageKey);
  const img = useRef<HTMLImageElement>(null);
  const [broken, setBroken] = useState(false);

  const fail = () => {
    setBroken(true);
    onBroken?.();
  };
  // A picture that finished, or failed, before React was listening never says so: ask it.
  useEffect(() => {
    const el = img.current;
    if (!el || !el.complete) return;
    if (el.naturalWidth === 0) fail();
    else onLoaded?.();
    // Once, when the page wakes up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!src || broken) return null;

  const picture = (
    <Image
      ref={img}
      src={src}
      alt=""
      fill
      sizes={SIZES[slot](withRight)}
      preload={preload}
      loading={preload ? undefined : eager ? "eager" : "lazy"}
      draggable={false}
      onError={fail}
      onLoad={onLoaded}
      className="object-cover object-center"
    />
  );

  const frame = cn("relative block overflow-hidden bg-sunken", className);
  if (!link) {
    return (
      <div {...rest} className={frame}>
        {picture}
      </div>
    );
  }
  const onClick = countClicks ? () => countBannerClick(slot, imageKey) : undefined;
  if (isInternalLink(link)) {
    return (
      <Link {...rest} href={link} aria-label={label} draggable={false} onClick={onClick} className={frame}>
        {picture}
      </Link>
    );
  }
  return (
    <a {...rest} href={link} target="_blank" rel="noopener noreferrer" aria-label={`${label} (opens in a new tab)`} draggable={false} onClick={onClick} className={frame}>
      {picture}
    </a>
  );
}

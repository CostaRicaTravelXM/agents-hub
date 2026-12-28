"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { BadgePercent, GraduationCap, PlaneTakeoff } from "lucide-react";
import { mediaUrl } from "@/lib/media";
import { cn } from "@/lib/utils";

export type HomePictureKind = "trip" | "offer" | "course";

/**
 * The picture of a FAM trip tile, a "Current offers" row or the learning card on Home. When there
 * is no picture, or it cannot be loaded, a soft branded panel with the module's
 * own icon takes its place, so Home never shows an empty box.
 *
 * Fills its parent, which must be positioned. "trip" stays deep enough for the
 * white title that sits over it; "offer" and "course" are the small picture beside the title.
 */
export function HomePicture({ imageKey, alt, kind, sizes, zoomOnHover }: { imageKey: string | null | undefined; alt: string; kind: HomePictureKind; sizes: string; zoomOnHover?: boolean }) {
  const img = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState(false);
  const src = mediaUrl(imageKey);

  // A picture that failed before this component was ready never tells React about it.
  useEffect(() => {
    const el = img.current;
    if (el && el.complete && el.naturalWidth === 0) setFailed(true);
  }, []);

  if (!src || failed) return <HomePicturePlaceholder kind={kind} />;
  return (
    <Image
      ref={img}
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      onError={() => setFailed(true)}
      className={cn("object-cover", zoomOnHover && "transition-transform duration-[340ms] ease-standard group-hover:scale-[1.04]")}
    />
  );
}

export function HomePicturePlaceholder({ kind }: { kind: HomePictureKind }) {
  if (kind === "course") {
    return (
      <span data-home-placeholder="course" aria-hidden className="absolute inset-0 grid place-items-center bg-lime/20 text-ink">
        <GraduationCap className="size-7 stroke-[1.75]" />
      </span>
    );
  }
  if (kind === "offer") {
    return (
      <span data-home-placeholder="offer" aria-hidden className="absolute inset-0 grid place-items-center bg-sunset/20 text-ink">
        <BadgePercent className="size-7 stroke-[1.75]" />
      </span>
    );
  }
  return (
    <span
      data-home-placeholder="trip"
      aria-hidden
      className="absolute inset-0 grid place-items-center bg-[var(--xm-moss-green)] bg-[radial-gradient(120%_80%_at_50%_0%,rgba(255,255,255,0.22),transparent_70%)] pb-[30%]"
    >
      <span className="grid size-20 place-items-center rounded-pill bg-white/15 text-white">
        <PlaneTakeoff className="size-9 stroke-[1.5]" />
      </span>
    </span>
  );
}

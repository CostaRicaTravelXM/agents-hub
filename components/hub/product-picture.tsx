"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Amazon's picture of a product, shown straight from Amazon's picture server in a
 * fixed white tile, so the text beside it never moves while the picture arrives.
 * A plain <img>: the Hub does not fetch, resize or store the file. If the picture
 * cannot be loaded, the tile goes away and the product reads as it would without one.
 */
export function ProductPicture({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const img = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState(false);

  // A picture that failed before this component was ready never tells React about it.
  useEffect(() => {
    const el = img.current;
    if (el && el.complete && el.naturalWidth === 0) setFailed(true);
  }, []);

  if (failed) return null;
  return (
    <span data-product-picture className={cn("block size-20 shrink-0 overflow-hidden rounded-md border border-line bg-white p-1.5 md:size-24", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Amazon's picture, on purpose not sent through the image optimizer */}
      <img ref={img} src={src} alt={alt} width={300} height={300} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="size-full object-contain" />
    </span>
  );
}

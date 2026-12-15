"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, ClipboardCheck } from "lucide-react";

/** Shown on every page of the app until the advisor completes their profile. Asked, never required. */
export function ProfileBanner() {
  const pathname = usePathname();
  // The form itself is the answer to the banner.
  if (pathname.startsWith("/profile/complete")) return null;
  return (
    <Link
      href="/profile/complete"
      className="group sticky top-0 z-30 flex min-h-12 items-center justify-center gap-2.5 border-b border-line bg-toucan px-4 py-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))] font-ui text-[15px] leading-snug text-ink"
    >
      <ClipboardCheck aria-hidden className="size-5 shrink-0 stroke-[1.75]" />
      <span>
        Your profile is not complete. <span className="font-semibold underline underline-offset-2">Click here to complete it</span>
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 stroke-[2] transition-[translate] duration-200 ease-standard group-hover:translate-x-0.5" />
    </Link>
  );
}

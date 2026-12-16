"use client";

import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * A table row that opens a page wherever it is clicked. The row still holds a
 * real link (its title), so the keyboard, screen readers and "open in new tab"
 * keep working; a click on a link or button inside is left to that control.
 */
export function RowLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  const router = useRouter();
  return (
    <tr
      className={cn("cursor-pointer transition-colors duration-120 hover:bg-page", className)}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a, button, input, select, label")) return;
        if (window.getSelection()?.toString()) return;
        if (e.metaKey || e.ctrlKey) window.open(href, "_blank", "noopener");
        else router.push(href);
      }}
    >
      {children}
    </tr>
  );
}

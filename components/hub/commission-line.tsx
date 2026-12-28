import Link from "next/link";
import type { CommissionLine as Line } from "@/lib/hub/commission";
import { cn } from "@/lib/utils";

/** The commission sentence with its link to the FAQ. Renders nothing when there is no sentence. */
export function CommissionLine({ line, className }: { line: Line | null | undefined; className?: string }) {
  if (!line) return null;
  return (
    <p data-commission-line className={cn("text-[15px] leading-[1.5] text-body", className)}>
      {line.text}{" "}
      <Link href={line.href} className="xm-link font-semibold whitespace-nowrap">
        {line.linkLabel}
      </Link>
    </p>
  );
}

import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * One line of the slim column beside a request: closed, it says what it holds
 * (a count, a state); pressed, it opens in place. `alert`: something in it
 * needs a person, so the line says so in red.
 */
export function SideRow({ name, icon, label, value, alert, children }: { name: string; icon: React.ReactNode; label: string; value?: React.ReactNode; alert?: boolean; children: React.ReactNode }) {
  return (
    <details data-row={name} className="group/row">
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 transition-colors duration-120 ease-standard hover:bg-page md:px-5 [&::-webkit-details-marker]:hidden [&>svg]:size-5 [&>svg]:shrink-0 [&>svg]:stroke-[1.75] [&>svg]:text-muted">
        {icon}
        <h2 className="shrink-0 font-ui text-[16px] font-semibold text-ink">{label}</h2>
        <span className={cn("min-w-0 flex-1 truncate text-right text-[15px] tabular-nums", alert ? "font-semibold text-danger" : "text-body")}>{value}</span>
        <ChevronDown aria-hidden className="transition-[rotate] duration-200 ease-standard group-open/row:rotate-180" />
      </summary>
      <div className="px-4 pt-1 pb-5 md:px-5">{children}</div>
    </details>
  );
}

import Link from "next/link";
import { cn } from "@/lib/utils";

const SIDES = [
  { key: "hub", href: "/dashboard", label: "Agents view" },
  { key: "admin", href: "/admin", label: "Admin" },
] as const;

/**
 * For the TravelXM team only: two links at the top of the navigation that move between what
 * advisors see and the admin area. The side you are on is the ink pill, like the rest of the
 * main navigation. Render it only for people the admin layout lets in.
 */
export function ViewSwitch({ current, onNavigate, className }: { current: "hub" | "admin"; onNavigate?: () => void; className?: string }) {
  return (
    <nav aria-label="Switch view" className={cn("grid grid-cols-2 gap-1 rounded-pill bg-sunken p-1", className)}>
      {SIDES.map((side) => {
        const active = side.key === current;
        return (
          <Link
            key={side.key}
            href={side.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-11 min-w-0 items-center justify-center rounded-pill px-2 font-ui text-[15px] font-semibold whitespace-nowrap transition-[background-color,color,scale] duration-120 ease-standard active:scale-[.98]",
              active ? "bg-ink text-white" : "text-body hover:bg-line hover:text-ink",
            )}
          >
            <span data-nav-label className="min-w-0 truncate">
              {side.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

/** The role this person holds, as one quiet line under the switch in the admin area. A long custom name is cut with "…" and kept in the tooltip. */
export function RoleLine({ roleName, className }: { roleName: string; className?: string }) {
  return (
    <p data-nav-label="user" title={`Your role: ${roleName}`} className={cn("truncate px-3 text-[15px] text-muted", className)}>
      Role: <span className="font-semibold text-body">{roleName}</span>
    </p>
  );
}

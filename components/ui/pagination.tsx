import Link from "next/link";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { cn } from "@/lib/utils";

/** Rows per page on every list. One number so lists behave the same everywhere. */
export const PAGE_SIZE = 25;

/** The page asked for in the address, never below 1. */
export function pageFrom(value: string | string[] | undefined): number {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return Number.isSafeInteger(n) && n > 0 ? Math.min(n, 100_000) : 1;
}

/** First and last row of a page, for `.range(from, to)`. */
export function pageRange(page: number, size = PAGE_SIZE): [number, number] {
  return [(page - 1) * size, page * size - 1];
}

/** A search typed by a person, made safe to put inside a filter. */
export function searchTerm(value: string | string[] | undefined, max = 80): string {
  const raw = (Array.isArray(value) ? value[0] : value) ?? "";
  return raw.replace(/[,()%*\\"]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function href(base: string, params: Record<string, string | undefined>, page: number) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  if (page > 1) q.set("page", String(page));
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

const step = "inline-flex h-11 items-center gap-1 rounded-pill border border-line bg-card px-4 font-ui text-[15px] font-semibold text-ink transition-colors duration-120 ease-standard hover:border-ink";

/**
 * "Showing 26–50 of 312" with Previous and Next. Plain links, so a page can be
 * bookmarked, opened in a new tab, and works without JavaScript.
 */
export function Pagination({ base, params = {}, page, total, size = PAGE_SIZE, noun = ["result", "results"], className }: { base: string; params?: Record<string, string | undefined>; page: number; total: number; size?: number; noun?: [string, string]; className?: string }) {
  if (total <= 0) return null;
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(page, pages);
  const first = (current - 1) * size + 1;
  const last = Math.min(total, current * size);
  return (
    <nav aria-label="Pages" className={cn("mt-5 flex flex-wrap items-center justify-between gap-3", className)}>
      <p className="text-[15px] text-muted" aria-live="polite">
        {total <= size ? `${total} ${noun[total === 1 ? 0 : 1]}` : `Showing ${first}–${last} of ${total} ${noun[1]}`}
      </p>
      {pages > 1 ? (
        <div className="flex items-center gap-2">
          {current > 1 ? (
            <Link href={href(base, params, current - 1)} rel="prev" className={step}>
              <ChevronLeft aria-hidden className="size-4 stroke-[2]" /> Previous
            </Link>
          ) : null}
          <span className="px-2 text-[15px] text-muted tabular-nums">
            Page {current} of {pages}
          </span>
          {current < pages ? (
            <Link href={href(base, params, current + 1)} rel="next" className={step}>
              Next <ChevronRight aria-hidden className="size-4 stroke-[2]" />
            </Link>
          ) : null}
        </div>
      ) : null}
    </nav>
  );
}

/** A search box that works as a plain form: Enter searches, and the other filters in the address are kept. */
export function SearchBox({ action, name = "q", value, label, placeholder, keep = {}, className }: { action: string; name?: string; value: string; label: string; placeholder: string; keep?: Record<string, string | undefined>; className?: string }) {
  const id = `search-${name}-${action.replace(/\W+/g, "-")}`;
  return (
    <form action={action} role="search" data-tour="search" className={cn("flex items-center gap-2", className)}>
      {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <div className="relative min-w-0 flex-1">
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 stroke-[1.75] text-muted" />
        <input
          id={id}
          name={name}
          type="search"
          defaultValue={value}
          placeholder={placeholder}
          className="h-11 w-full rounded-pill border border-control bg-card pr-4 pl-11 text-[15px] text-ink placeholder:text-muted focus-visible:border-ink focus-visible:outline-none"
        />
      </div>
      <button type="submit" className="inline-flex h-11 shrink-0 items-center rounded-pill bg-ink px-5 font-ui text-[15px] font-semibold text-white transition-colors duration-120 ease-standard hover:bg-stone">
        Search
      </button>
      {value ? (
        <Link href={href(action, keep, 1)} className="inline-flex h-11 shrink-0 items-center px-2 font-ui text-[15px] font-semibold text-link hover:text-link-hover">
          Clear
        </Link>
      ) : null}
    </form>
  );
}

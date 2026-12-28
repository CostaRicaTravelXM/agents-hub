"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ClipboardList, Search, UserRound } from "lucide-react";
import { leave } from "@/components/admin/leave-guard";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { SEARCH_MIN, type StaffHits } from "@/lib/hub/staff-search";
import { cn } from "@/lib/utils";

/**
 * One search box for the whole of Admin: a person or a request, by whatever the
 * caller says on the phone. `compact`: the round button of the phone header.
 * Ctrl + K (Command + K on a Mac) opens it from anywhere.
 */
export function StaffSearch({ people, requests, compact }: { people: boolean; requests: boolean; compact?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<(StaffHits & { q: string }) | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      // Two of these are on the page, one per screen size; only the one in sight answers. Another dialog open keeps the keys.
      if (!trigger.current?.getClientRects().length) return;
      e.preventDefault();
      if (!document.querySelector("[role=dialog],[role=alertdialog]")) setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const term = q.trim();
  useEffect(() => {
    if (!open || term.length < SEARCH_MIN) return;
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/search?q=${encodeURIComponent(term)}`, { signal: stop.signal });
        if (!res.ok) throw new Error();
        setFound({ ...((await res.json()) as StaffHits), q: term });
        setFailed(false);
        setAt(0);
      } catch {
        if (!stop.signal.aborted) setFailed(true);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [open, term]);

  const ready = term.length >= SEARCH_MIN && found ? found : null;
  const groups = [
    { key: "people", label: "People", icon: UserRound, hits: ready?.people ?? [], first: 0 },
    { key: "requests", label: "Requests", icon: ClipboardList, hits: ready?.requests ?? [], first: ready?.people.length ?? 0 },
  ].filter((g) => g.hits.length);
  const all = groups.flatMap((g) => g.hits);
  const what = people && requests ? "Name, agency, email or request number" : people ? "Name, agency or email" : "Advisor, agency, trip or request number";
  const change = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setQ("");
      setFound(null);
      setFailed(false);
    }
  };
  const go = (href: string) => {
    change(false);
    leave(() => router.push(href));
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      // Only what was searched for: not the results of the letters before.
      if (all[at] && ready?.q === term) go(all[at].href);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && all.length) {
      e.preventDefault();
      const next = (at + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length;
      setAt(next);
      document.getElementById(`staff-hit-${next}`)?.scrollIntoView({ block: "nearest" });
    }
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        data-tour="admin-search"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        aria-label={`Search ${people && requests ? "people and requests" : people ? "people" : "requests"}`}
        onClick={() => setOpen(true)}
        className={
          compact
            ? "grid size-11 place-items-center rounded-pill bg-card text-ink transition-[background-color,scale] duration-120 ease-standard hover:bg-sunken active:scale-[.96]"
            : "flex h-12 items-center gap-2.5 rounded-pill bg-card pr-3 pl-4 font-ui text-[15px] font-semibold text-ink shadow-card transition-[background-color,scale] duration-120 ease-standard hover:bg-sunken active:scale-[.98]"
        }
      >
        <Search aria-hidden className="size-5 stroke-[1.75]" />
        {compact ? null : (
          <>
            Search
            <kbd className="rounded-md bg-sunken px-2 py-0.5 font-ui text-[15px] font-semibold text-muted">Ctrl K</kbd>
          </>
        )}
      </button>
      <Dialog open={open} onOpenChange={change}>
        <DialogContent
          title="Search"
          quiet
          className="top-4 h-auto max-h-[calc(100dvh-32px)] translate-y-0 md:top-[12vh] md:max-h-[76dvh]"
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            trigger.current?.focus();
          }}
        >
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 stroke-[1.75] text-muted" />
            <input
              autoFocus
              type="search"
              role="combobox"
              aria-label={what}
              aria-expanded={all.length > 0}
              aria-controls="staff-hits"
              aria-autocomplete="list"
              aria-activedescendant={all.length ? `staff-hit-${at}` : undefined}
              autoComplete="off"
              spellCheck={false}
              maxLength={80}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={what}
              className="h-14 w-full rounded-pill border border-control bg-card pr-4 pl-12 text-[16px] text-ink placeholder:text-muted focus-visible:border-ink focus-visible:outline-none"
            />
          </div>
          <p role="status" className={cn("mt-4 text-[15px] text-muted", all.length && !failed && "sr-only")}>
            {failed ? "The search did not work. Check your connection and type again." : term.length < SEARCH_MIN ? "Type at least 2 letters or numbers." : !ready ? "Searching…" : all.length ? `${all.length} found` : `Nothing found for “${ready.q}”.`}
          </p>
          <div id="staff-hits" role="listbox" aria-label="Results">
            {groups.map(({ key, label, icon: Icon, hits, first }) => (
              <div key={key} role="group" aria-labelledby={`staff-hits-${key}`} className="mt-4">
                <p id={`staff-hits-${key}`} className="mb-1 px-3 font-ui text-[15px] font-semibold text-muted">
                  {label}
                </p>
                {hits.map((hit, i) => (
                  <div
                    key={hit.href}
                    id={`staff-hit-${first + i}`}
                    role="option"
                    aria-selected={first + i === at}
                    onPointerMove={() => setAt(first + i)}
                    onClick={() => go(hit.href)}
                    className={cn("flex min-h-16 cursor-pointer items-center gap-3 rounded-md px-3 py-2.5", first + i === at && "bg-sunken")}
                  >
                    <Icon aria-hidden className="size-5 shrink-0 stroke-[1.75] text-muted" />
                    <span className="min-w-0">
                      <span className="line-clamp-2 font-ui text-[16px] leading-snug font-semibold break-words text-ink">{hit.title}</span>
                      {hit.detail ? <span className="mt-0.5 block text-[15px] break-words text-body">{hit.detail}</span> : null}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

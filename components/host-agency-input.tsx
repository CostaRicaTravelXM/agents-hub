"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Building2, Plus } from "lucide-react";
import { Input } from "@/components/ui/form";
import { closeHostMatch, hostSuggestions, isNewAgency } from "@/lib/hub/host-match";
import { cn } from "@/lib/utils";

/** Suggestions shown under the box: a short list that follows the typing, which phones handle well. */
const MAX_SUGGESTIONS = 30;

type Lookup = { for: string; suggestions: string[]; didYouMean: string | null; isNew: boolean };

/**
 * The host agency box, shared by the sign-up forms and the profile form.
 *
 * - Shows the host agencies TravelXM has in Zoho as the advisor types (from 2 letters on),
 *   and offers to add the name as a new one when it is not there.
 * - When the name typed is a near miss of a verified agency ("cruise bros" for
 *   "Cruise Brothers"), asks "Did you mean …?" once they leave the box. One tap
 *   accepts it; what they typed is never changed for them.
 *
 * `agencies`: the verified names, when the page already has them (profile form).
 * Without it the names are asked from /api/host-agencies (sign-up, where the
 * list is not sent to the browser).
 */
export function HostAgencyInput({
  id,
  name,
  value,
  onChange,
  agencies,
  invalid,
  describedBy,
}: {
  id: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
  agencies?: string[];
  invalid?: boolean;
  describedBy?: string;
}) {
  const listId = useId();
  const typed = value.trim();
  const [remote, setRemote] = useState<Lookup>({ for: "", suggestions: [], didYouMean: null, isNew: false });
  const [open, setOpen] = useState(false);
  /** The line the arrow keys are on; -1 is none. */
  const [at, setAt] = useState(-1);
  // The value the advisor has left the box with: the question is asked about that one only.
  const [settled, setSettled] = useState<string | null>(null);
  const [declined, setDeclined] = useState<string | null>(null);
  const latest = useRef("");

  useEffect(() => {
    if (agencies) return;
    latest.current = typed;
    if (typed.length < 2) return;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/host-agencies?q=${encodeURIComponent(typed)}`);
        if (!res.ok) return;
        const body = (await res.json()) as { suggestions?: string[]; didYouMean?: string | null; isNew?: boolean };
        // A slower answer for an earlier spelling is dropped.
        if (latest.current === typed) setRemote({ for: typed, suggestions: body.suggestions ?? [], didYouMean: body.didYouMean ?? null, isNew: body.isNew ?? false });
      } catch {
        // No suggestions: the name is taken as typed.
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [typed, agencies]);

  const lookup: Lookup = agencies
    ? { for: typed, suggestions: hostSuggestions(typed, agencies, MAX_SUGGESTIONS), didYouMean: closeHostMatch(typed, agencies), isNew: isNewAgency(typed, agencies) }
    : remote.for === typed
      ? remote
      : { for: typed, suggestions: [], didYouMean: null, isNew: false };
  const meant = settled === typed && declined !== typed && lookup.didYouMean && lookup.didYouMean !== typed ? lookup.didYouMean : null;

  // Not for the first letters of a name that is still matching others.
  const offersNew = lookup.isNew && (!lookup.suggestions.length || typed.length >= 5);
  const lines = [...lookup.suggestions, ...(offersNew ? [typed] : [])];
  const shown = open && lines.length > 0 && !(lines.length === 1 && lookup.suggestions[0] === value);
  const pick = (picked: string) => {
    onChange(picked);
    setSettled(picked);
    setOpen(false);
    setAt(-1);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && shown) {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "Enter" && shown && lines[at]) {
      e.preventDefault();
      pick(lines[at]);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && lines.length) {
      e.preventDefault();
      setOpen(true);
      const next = at < 0 && e.key === "ArrowUp" ? lines.length - 1 : (at + (e.key === "ArrowDown" ? 1 : -1) + lines.length) % lines.length;
      setAt(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
    }
  };

  return (
    <>
      <div className="relative">
        <Input
          id={id}
          name={name}
          role="combobox"
          aria-expanded={shown}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={shown && at >= 0 ? `${listId}-${at}` : undefined}
          value={value}
          onChange={(e) => {
            setSettled(null);
            setOpen(true);
            setAt(-1);
            onChange(e.target.value);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => {
            setSettled(typed);
            setOpen(false);
          }}
          autoComplete="off"
          maxLength={200}
          aria-invalid={invalid}
          aria-describedby={describedBy}
        />
        <ul id={listId} role="listbox" aria-label="Host agencies" hidden={!shown} className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-md border border-line bg-card p-1 shadow-card">
          {shown
            ? lines.map((line, i) => {
                const isNew = i === lookup.suggestions.length;
                const Icon = isNew ? Plus : Building2;
                return (
                  <li
                    key={isNew ? "new" : line}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === at}
                    // Keeps the box focused, so leaving it does not close the list before the tap counts.
                    onPointerDown={(e) => e.preventDefault()}
                    onPointerMove={() => setAt(i)}
                    onClick={() => pick(line)}
                    className={cn("flex min-h-12 cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-[16px] text-ink", i === at && "bg-sunken")}
                  >
                    <Icon aria-hidden className="size-5 shrink-0 stroke-[1.75] text-muted" />
                    <span className="min-w-0 break-words">{isNew ? <>Add “{line}” as a new host agency</> : line}</span>
                  </li>
                );
              })
            : null}
        </ul>
      </div>
      <div aria-live="polite">
        {meant ? (
          <div className="mt-2 rounded-md bg-sunken p-3 text-[15px] text-ink" data-did-you-mean>
            <p>
              Did you mean <span className="font-semibold">{meant}</span>?
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  onChange(meant);
                  setSettled(meant);
                }}
                className="inline-flex min-h-11 items-center rounded-md border border-ink bg-card px-4 font-ui text-[15px] font-semibold text-ink transition-colors duration-120 hover:bg-page"
              >
                Yes, use {meant}
              </button>
              <button type="button" onClick={() => setDeclined(typed)} className="inline-flex min-h-11 items-center rounded-md px-3 font-ui text-[15px] font-semibold text-body underline underline-offset-4">
                No, keep what I typed
              </button>
            </div>
          </div>
        ) : settled === typed && lookup.isNew ? (
          <p className="mt-2 text-[15px] text-muted" data-new-agency>
            New to TravelXM. We will add “{typed}” when you save.
          </p>
        ) : null}
      </div>
    </>
  );
}

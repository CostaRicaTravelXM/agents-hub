"use client";

import { useState, useTransition } from "react";
import { Phone } from "lucide-react";
import { saveTripMobile } from "@/app/actions/quotes";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { notify } from "@/components/ui/toast";
import { keepPage } from "@/lib/keep-page";

/** "Mobile on trip": shown with its Change button once it is there, asked for while it is not. */
export function TripMobile({ quoteId, mobile, canEdit = true }: { quoteId: number; mobile: string | null; canEdit?: boolean }) {
  const [value, setValue] = useState(mobile ?? "");
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const id = `trip-mobile-${quoteId}`;

  if (!canEdit || (mobile && !editing)) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-3 text-[16px]">
          <Phone aria-hidden className="size-5 shrink-0 stroke-[1.75] text-muted" />
          <span>
            <span className="block text-[15px] text-muted">Traveler’s mobile on the trip</span>
            {mobile ? (
              <a href={`tel:${mobile.replace(/[^+\d]/g, "")}`} className="xm-link font-semibold">
                {mobile}
              </a>
            ) : (
              <span className="text-ink">Not given yet</span>
            )}
          </span>
        </p>
        {canEdit ? (
          <Button
            variant="secondary"
            onClick={() => {
              setValue(mobile ?? "");
              setEditing(true);
            }}
          >
            Change
          </Button>
        ) : null}
      </div>
    );
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const res = await keepPage(saveTripMobile)(quoteId, value);
          setError(res.ok ? null : res.error);
          if (!res.ok) return;
          setEditing(false);
          notify.success(value.trim() ? "Mobile saved" : "Mobile removed");
        });
      }}
    >
      <Field label="Traveler’s mobile on the trip" htmlFor={id} optional error={error} hint="With the country code. For our team in Costa Rica, while they travel.">
        <Input id={id} type="tel" inputMode="tel" autoComplete="off" maxLength={30} placeholder="+1 305 555 0123" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={Boolean(error)} />
      </Field>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="secondary" loading={pending} disabled={!mobile && !value.trim()}>
          Save the mobile
        </Button>
        {editing ? (
          <Button variant="ghost" disabled={pending} onClick={() => (setEditing(false), setError(null))}>
            Keep it as it was
          </Button>
        ) : null}
      </div>
    </form>
  );
}

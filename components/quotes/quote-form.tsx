"use client";

import { useActionState, useState } from "react";
import { Send } from "lucide-react";
import { createQuote } from "@/app/actions/quotes";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea, keepValues } from "@/components/ui/form";
import { TRIP_PURPOSES } from "@/lib/hub/quote-stages";

export type QuoteSource = { kind: "offer" | "fam_trip"; slug: string; title: string };

/** "Request a quote": the trip in a dozen plain questions. Only travelers is always required. */
export function QuoteForm({ source }: { source?: QuoteSource | null }) {
  const [state, action, pending] = useActionState(createQuote, undefined);
  // One key per form, so a double click or a retry after a slow answer makes one request.
  const [clientKey] = useState(() => crypto.randomUUID());
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const fe = state?.fieldErrors ?? {};

  return (
    <form action={action} onSubmit={keepValues(action)} className="grid gap-6 md:grid-cols-2" noValidate>
      <input type="hidden" name="client_key" value={clientKey} />
      {source ? (
        <>
          <input type="hidden" name="source_kind" value={source.kind} />
          <input type="hidden" name="source_slug" value={source.slug} />
          <input type="hidden" name="source_title" value={source.title} />
          <p className="rounded-md bg-sunken p-4 text-[16px] text-ink md:col-span-2">
            About: <strong className="font-semibold">{source.title}</strong>
          </p>
        </>
      ) : null}

      {state?.error ? (
        <p role="alert" className="rounded-md border border-danger bg-card p-4 text-[16px] text-danger md:col-span-2">
          {state.error}
        </p>
      ) : null}

      <Field label="Trip or client name" htmlFor="title" optional error={fe.title} hint="For you to recognise it later, like “Miller family, spring break”." className="md:col-span-2">
        <Input id="title" name="title" maxLength={120} autoComplete="off" />
      </Field>

      <Field label="Start date" htmlFor="start_date" optional error={fe.start_date}>
        <Input id="start_date" name="start_date" type="date" min={today} aria-invalid={Boolean(fe.start_date)} />
      </Field>
      <Field label="Return date" htmlFor="end_date" optional error={fe.end_date}>
        <Input id="end_date" name="end_date" type="date" min={today} aria-invalid={Boolean(fe.end_date)} />
      </Field>
      <label className="flex min-h-11 items-center gap-3 text-[16px] text-ink md:col-span-2">
        <input type="checkbox" name="flexible_dates" className="size-5 accent-(--xm-primary)" />
        These dates are flexible
      </label>

      <Field label="Adults" htmlFor="adults" error={fe.adults}>
        <Input id="adults" name="adults" type="number" inputMode="numeric" min={1} max={200} defaultValue={2} required aria-invalid={Boolean(fe.adults)} />
      </Field>
      <Field label="Children under 14" htmlFor="children" optional error={fe.children}>
        <Input id="children" name="children" type="number" inputMode="numeric" min={0} max={200} aria-invalid={Boolean(fe.children)} />
      </Field>
      <Field label="Rooms" htmlFor="rooms" optional error={fe.rooms}>
        <Input id="rooms" name="rooms" type="number" inputMode="numeric" min={1} max={100} aria-invalid={Boolean(fe.rooms)} />
      </Field>
      <Field label="Budget per person, in US dollars" htmlFor="budget_per_person" optional error={fe.budget_per_person} hint="Without flights. A rough figure is fine.">
        <Input id="budget_per_person" name="budget_per_person" type="number" inputMode="decimal" min={0} step={50} aria-invalid={Boolean(fe.budget_per_person)} />
      </Field>

      <Field label="Leaving from" htmlFor="departure_city" optional error={fe.departure_city}>
        <Input id="departure_city" name="departure_city" maxLength={120} placeholder="City or airport" />
      </Field>
      <Field label="Occasion" htmlFor="purpose" optional error={fe.purpose}>
        <NativeSelect id="purpose" name="purpose" defaultValue="">
          <option value="">Choose one</option>
          {TRIP_PURPOSES.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </NativeSelect>
      </Field>

      <Field label="What would they like to do?" htmlFor="interests" optional error={fe.interests} hint="Regions, hotels, tours or the pace they enjoy." className="md:col-span-2">
        <Textarea id="interests" name="interests" rows={3} maxLength={2000} />
      </Field>
      <Field label="Anything else we should know" htmlFor="notes" optional error={fe.notes} hint="Ages, mobility, celebrations, must-haves. With no dates yet, tell us roughly when." className="md:col-span-2">
        <Textarea id="notes" name="notes" rows={4} maxLength={4000} aria-invalid={Boolean(fe.notes)} />
      </Field>

      <div className="md:col-span-2">
        <Button type="submit" size="lg" loading={pending} className="w-full sm:w-auto">
          <Send aria-hidden /> Send request
        </Button>
        <p className="mt-3 text-[15px] text-muted">Our team answers here in the Hub and emails you each time there is news.</p>
      </div>
    </form>
  );
}

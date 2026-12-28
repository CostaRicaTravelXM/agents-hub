"use client";

import { useActionState, useState } from "react";
import { ChevronDown, ListPlus, Send } from "lucide-react";
import { createQuote } from "@/app/actions/quotes";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea, keepValues } from "@/components/ui/form";
import { TRIP_PURPOSES } from "@/lib/hub/quote-stages";
import { ACTIVITY_LEVELS, ACTIVITY_LEVEL_KEYS, ARRIVAL_AIRPORTS, ARRIVAL_AIRPORT_KEYS, BUDGET_FLIGHTS, BUDGET_FLIGHTS_KEYS, CHILD_UNDER, MAX_CHILD_AGES, TRIP_KINDS, TRIP_KIND_KEYS, nightsBetween, nightsNote } from "@/lib/hub/quote-details";
import { cn } from "@/lib/utils";
import { keepPage } from "@/lib/keep-page";

export type QuoteSource = { kind: "offer" | "fam_trip" | "course"; slug: string; title: string };
/** What the page the advisor came from already knows (an offer's nights and places). They can change it. */
export type QuotePrefill = { nights: number | null; interests: string | null; notes?: string };
type CommissionNote = { text: string; href: string; linkLabel: string };

/**
 * "Request a quote": the trip in a dozen plain questions. Only travelers is always required.
 *
 * `clientKey` and `minDate` come from the server page, so the form the server
 * draws and the one the browser takes over are the same (no value made up twice).
 */
export function QuoteForm({ source, clientKey: givenKey, minDate, prefill, commission }: { source?: QuoteSource | null; clientKey: string; minDate: string; prefill?: QuotePrefill | null; commission?: CommissionNote | null }) {
  const [state, action, pending] = useActionState(keepPage(createQuote), undefined);
  // One key per form, so a double click or a retry after a slow answer makes one request.
  // Kept for as long as the form is on screen, even if the page behind it is drawn again.
  const [clientKey] = useState(givenKey);
  // The first day that can be chosen is the earliest "today" on Earth, so nobody's own today is greyed out.
  const [today] = useState(minDate);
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
            {source.kind === "course" ? "Started from the masterclass: " : "About: "}
            <strong className="font-semibold">{source.title}</strong>
            {prefill ? <span className="mt-1 block text-[15px] text-body">We filled in {[prefill.nights ? "the nights" : null, prefill.interests ? "the places" : null].filter(Boolean).join(" and ")} from the offer. Change anything that does not fit your client.</span> : null}
          </p>
        </>
      ) : null}

      {state?.error ? (
        <p role="alert" className="rounded-md border border-danger bg-card p-4 text-[16px] text-danger md:col-span-2">
          {state.error}
        </p>
      ) : null}

      <TripFields fe={fe} today={today} prefill={prefill} />

      <div className="md:col-span-2">
        <Button type="submit" size="lg" loading={pending} data-tour="quote-submit" className="w-full sm:w-auto">
          <Send aria-hidden /> Send request
        </Button>
        <p className="mt-3 text-[15px] text-muted">Our team answers here in the Hub and emails you each time there is news.</p>
        {commission ? (
          <p data-commission-line className="mt-2 text-[15px] leading-[1.5] text-body">
            {commission.text}{" "}
            <a href={commission.href} target="_blank" rel="noopener" className="xm-link font-semibold whitespace-nowrap">
              {commission.linkLabel}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </p>
        ) : null}
      </div>
    </form>
  );
}

/**
 * The trip itself. One set of questions, used by the advisor's form and by the
 * team's "New request for an advisor", so both are checked by the same rules
 * (requestSchema) and can never drift apart.
 *
 * Nights, the children's ages and "does the budget include flights" sit next to
 * the question they belong to, and the last two only show once there is
 * something to ask about. The other optional questions are one section at the
 * end: open for the team, closed for the advisor, whose form stays short.
 */
export function TripFields({ fe, today, staff, prefill }: { fe: Record<string, string | undefined>; today: string; staff?: boolean; prefill?: QuotePrefill | null }) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  // Nights follow the dates until the person types their own number.
  // Nights that came with an offer count as typed: choosing dates does not overwrite them.
  const [nights, setNights] = useState(prefill?.nights ? String(prefill.nights) : "");
  const [nightsTyped, setNightsTyped] = useState(Boolean(prefill?.nights));
  const [children, setChildren] = useState(0);
  const [ages, setAges] = useState<string[]>([]);
  const [budget, setBudget] = useState("");
  const [airport, setAirport] = useState("");
  const [activity, setActivity] = useState("");
  const [more, setMore] = useState(Boolean(staff));

  const dates = (nextStart: string, nextEnd: string) => {
    setStart(nextStart);
    setEnd(nextEnd);
    if (nightsTyped && nights) return;
    const n = nightsBetween(nextStart, nextEnd);
    setNights(n && n >= 1 && n <= 365 ? String(n) : "");
    setNightsTyped(false);
  };
  const nightsNumber = /^\d+$/.test(nights) ? Number(nights) : null;
  const nightsHint = nightsNote(nightsNumber, start, end, !nightsTyped) ?? "How many nights in Costa Rica.";
  const ageBoxes = Math.min(children, MAX_CHILD_AGES);
  const shownAges = Array.from({ length: ageBoxes }, (_, i) => ages[i] ?? "");
  const teen = shownAges.some((a) => /^\d+$/.test(a) && Number(a) >= CHILD_UNDER && Number(a) <= 17);
  const moreError = Boolean(fe.trip_kind || fe.arrival_airport || fe.arrival_airport_other || fe.rooming || fe.activity_level || fe.trip_mobile);
  const moreOpen = more || moreError;
  const who = staff ? "they" : "your clients";

  return (
    <>
      <Field label="Trip or client name" htmlFor="title" optional error={fe.title} hint={staff ? "How the advisor and the team will recognise it, like “Miller family, spring break”." : "For you to recognise it later, like “Miller family, spring break”."} className="md:col-span-2">
        <Input id="title" name="title" maxLength={120} autoComplete="off" />
      </Field>

      <Field label="Start date" htmlFor="start_date" optional error={fe.start_date}>
        <Input id="start_date" name="start_date" type="date" min={today} aria-invalid={Boolean(fe.start_date)} onChange={(e) => dates(e.target.value, end)} />
      </Field>
      <Field label="Return date" htmlFor="end_date" optional error={fe.end_date}>
        <Input id="end_date" name="end_date" type="date" min={today} aria-invalid={Boolean(fe.end_date)} onChange={(e) => dates(start, e.target.value)} />
      </Field>
      <Field label="Nights" htmlFor="nights" optional error={fe.nights} hint={<span data-nights-note>{nightsHint}</span>}>
        <Input
          id="nights"
          name="nights"
          type="number"
          inputMode="numeric"
          min={1}
          max={365}
          value={nights}
          onChange={(e) => {
            setNights(e.target.value);
            setNightsTyped(true);
          }}
          aria-invalid={Boolean(fe.nights)}
        />
      </Field>
      <label className="flex min-h-11 items-center gap-3 self-start text-[16px] text-ink md:mt-8">
        <input type="checkbox" name="flexible_dates" className="size-5 accent-(--xm-primary)" />
        These dates are flexible
      </label>

      <Field tour="quote-travelers" label="Adults" htmlFor="adults" error={fe.adults}>
        <Input id="adults" name="adults" type="number" inputMode="numeric" min={1} max={200} defaultValue={2} required aria-invalid={Boolean(fe.adults)} />
      </Field>
      <Field label="Children under 14" htmlFor="children" optional error={fe.children}>
        <Input
          id="children"
          name="children"
          type="number"
          inputMode="numeric"
          min={0}
          max={200}
          aria-invalid={Boolean(fe.children)}
          onChange={(e) => {
            const n = Number(e.target.value);
            setChildren(Number.isInteger(n) && n > 0 ? Math.min(n, 200) : 0);
          }}
        />
      </Field>
      {/* Only the boxes on screen are sent: lowering the number of children drops the ages that went with them. */}
      <input type="hidden" name="children_ages" value={shownAges.filter((a) => a.trim() !== "").join(",")} />
      {ageBoxes > 0 ? (
        <fieldset className="md:col-span-2" data-child-ages>
          <legend className="font-ui text-[15px] font-semibold text-ink">
            {ageBoxes === 1 ? "Age of the child" : "Age of each child"}
            <span className="ml-1.5 font-normal text-muted">optional</span>
          </legend>
          <div className="mt-2 flex flex-wrap gap-3">
            {shownAges.map((age, i) => (
              <label key={i} className="block w-[92px]">
                <span className="mb-1 block text-[15px] text-muted">Child {i + 1}</span>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={17}
                  value={age}
                  aria-invalid={Boolean(fe.children_ages)}
                  onChange={(e) => setAges((prev) => Array.from({ length: Math.max(prev.length, ageBoxes) }, (_, k) => (k === i ? e.target.value : (prev[k] ?? ""))))}
                />
              </label>
            ))}
          </div>
          {fe.children_ages ? (
            <p className="mt-2 text-[15px] text-danger" role="alert">
              {fe.children_ages}
            </p>
          ) : (
            <p className="mt-2 text-[15px] text-muted">
              {teen
                ? `A traveler of ${CHILD_UNDER} or older pays the adult rate. Leave the age here: we will count them as an adult.`
                : `Age on the day of travel. Use 0 for a baby under one. Leave empty what you do not know.${children > MAX_CHILD_AGES ? ` For more than ${MAX_CHILD_AGES} children, write the other ages under “Who sleeps where”.` : ""}`}
            </p>
          )}
        </fieldset>
      ) : null}

      <Field label="Rooms" htmlFor="rooms" optional error={fe.rooms}>
        <Input id="rooms" name="rooms" type="number" inputMode="numeric" min={1} max={100} aria-invalid={Boolean(fe.rooms)} />
      </Field>
      <Field label="Budget per person for the whole trip, in US dollars" htmlFor="budget_per_person" optional error={fe.budget_per_person} hint="The total for each person, all days together, not per day. A rough figure is fine.">
        <Input id="budget_per_person" name="budget_per_person" type="number" inputMode="decimal" min={0} step={50} aria-invalid={Boolean(fe.budget_per_person)} onChange={(e) => setBudget(e.target.value)} />
      </Field>
      {budget.trim() ? (
        <fieldset className="md:col-span-2" data-budget-flights>
          <legend className="font-ui text-[15px] font-semibold text-ink">
            Does this budget include flights?
            <span className="ml-1.5 font-normal text-muted">optional</span>
          </legend>
          <div className="mt-2 flex flex-wrap gap-3">
            {BUDGET_FLIGHTS_KEYS.map((k) => (
              <label key={k} className={pill}>
                <input type="radio" name="budget_includes_flights" value={k} className="size-5 accent-(--xm-primary)" />
                {BUDGET_FLIGHTS[k]}
              </label>
            ))}
          </div>
          {fe.budget_includes_flights ? (
            <p className="mt-2 text-[15px] text-danger" role="alert">
              {fe.budget_includes_flights}
            </p>
          ) : (
            <p className="mt-2 text-[15px] text-muted">TravelXM quotes the trip in Costa Rica, not the flights. This tells us how much of the budget is for the trip itself.</p>
          )}
        </fieldset>
      ) : null}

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

      <Field tour="quote-interests" label="What would they like to do?" htmlFor="interests" optional error={fe.interests} hint="Regions, hotels, tours or the pace they enjoy." className="md:col-span-2">
        <Textarea id="interests" name="interests" rows={3} maxLength={2000} defaultValue={prefill?.interests ?? ""} />
      </Field>
      <Field label="Anything else we should know" htmlFor="notes" optional error={fe.notes} hint="Ages, mobility, celebrations, must-haves. With no dates yet, tell us roughly when." className="md:col-span-2">
        <Textarea id="notes" name="notes" rows={prefill?.notes ? 8 : 4} maxLength={4000} defaultValue={prefill?.notes ?? ""} aria-invalid={Boolean(fe.notes)} />
      </Field>

      {/* The questions the team would otherwise ask by email afterwards. Closed, the answers typed so far are still sent. */}
      <section data-tour="quote-more" className="rounded-lg border border-line md:col-span-2" aria-labelledby="more-details-title" data-more-details={moreOpen ? "open" : "closed"}>
        <h3 id="more-details-title">
          <button type="button" aria-expanded={moreOpen} aria-controls="more-details" onClick={() => setMore(!moreOpen)} className="flex min-h-16 w-full items-center gap-3 rounded-lg p-4 text-left hover:bg-sunken md:px-5">
            <span className="grid size-10 shrink-0 place-items-center rounded-pill bg-sunken text-ink">
              <ListPlus aria-hidden className="size-5 stroke-[1.75]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-ui text-[17px] font-semibold text-ink">A few details that speed up your quote</span>
              <span className="block text-[15px] text-muted">Optional. Five short questions we would otherwise ask you by email.</span>
            </span>
            <ChevronDown aria-hidden className={cn("size-6 shrink-0 stroke-[1.75] text-ink transition-transform duration-120", moreOpen && "rotate-180")} />
          </button>
        </h3>
        <div id="more-details" hidden={!moreOpen} className="grid gap-6 border-t border-line p-4 md:grid-cols-2 md:p-5">
          <Field label="What kind of trip is it?" htmlFor="trip_kind" optional error={fe.trip_kind}>
            <NativeSelect id="trip_kind" name="trip_kind" defaultValue="">
              <option value="">Choose one</option>
              {TRIP_KIND_KEYS.map((k) => (
                <option key={k} value={k}>
                  {TRIP_KINDS[k].label}: {TRIP_KINDS[k].hint.charAt(0).toLowerCase() + TRIP_KINDS[k].hint.slice(1)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Which airport do they arrive at?" htmlFor="arrival_airport" optional error={fe.arrival_airport}>
            <NativeSelect id="arrival_airport" name="arrival_airport" value={airport} onChange={(e) => setAirport(e.target.value)}>
              <option value="">Choose one</option>
              {ARRIVAL_AIRPORT_KEYS.map((k) => (
                <option key={k} value={k}>
                  {ARRIVAL_AIRPORTS[k]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {airport === "other" ? (
            <Field label="Which airport?" htmlFor="arrival_airport_other" optional error={fe.arrival_airport_other} className="md:col-span-2">
              <Input id="arrival_airport_other" name="arrival_airport_other" maxLength={120} autoComplete="off" />
            </Field>
          ) : null}
          <Field label="Who sleeps where?" htmlFor="rooming" optional error={fe.rooming} hint="For example: 2 adults in one room, 2 teens in another." className="md:col-span-2">
            <Textarea id="rooming" name="rooming" rows={2} maxLength={500} />
          </Field>
          <Field label="Traveler’s mobile on the trip" htmlFor="trip_mobile" optional error={fe.trip_mobile} hint="With the country code. For our team in Costa Rica, while they travel." className="md:col-span-2">
            <Input id="trip_mobile" name="trip_mobile" type="tel" inputMode="tel" maxLength={30} autoComplete="off" placeholder="+1 305 555 0123" />
          </Field>
          <fieldset className="md:col-span-2">
            <legend className="font-ui text-[15px] font-semibold text-ink">
              How active are {who}?<span className="ml-1.5 font-normal text-muted">optional</span>
            </legend>
            <div className="mt-2 grid gap-3 md:grid-cols-3">
              {ACTIVITY_LEVEL_KEYS.map((k) => (
                <label key={k} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-line p-4 text-[16px] text-ink has-checked:border-ink has-checked:bg-sunken">
                  <input type="radio" name="activity_level" value={k} checked={activity === k} onChange={() => setActivity(k)} className="mt-0.5 size-5 shrink-0 accent-(--xm-primary)" />
                  <span>
                    <span className="font-semibold">{ACTIVITY_LEVELS[k].label}</span>
                    <span className="block text-[15px] text-body">{ACTIVITY_LEVELS[k].hint}</span>
                  </span>
                </label>
              ))}
            </div>
            {fe.activity_level ? (
              <p className="mt-2 text-[15px] text-danger" role="alert">
                {fe.activity_level}
              </p>
            ) : activity ? (
              <button type="button" onClick={() => setActivity("")} className="xm-link mt-1 inline-flex min-h-11 items-center text-[15px] font-semibold">
                Clear this answer
              </button>
            ) : null}
          </fieldset>
        </div>
      </section>
    </>
  );
}

const pill = "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-pill border border-line px-4 text-[16px] text-ink has-checked:border-ink has-checked:bg-sunken";

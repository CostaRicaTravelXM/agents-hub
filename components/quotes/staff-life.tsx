"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, RotateCcw, Save } from "lucide-react";
import { closeQuoteAsStaff, reopenQuote, saveQuoteAfter } from "@/app/actions/quote-life";
import { retryQuoteCrm, setQuoteStatus, setQuoteValidUntil } from "@/app/actions/quotes";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/form";
import { notify } from "@/components/ui/toast";
import type { Result } from "@/lib/actions";
import type { AfterInput, QuoteAfter } from "@/lib/hub/quote-after";
import { CLOSE_KIND_LABELS, CLOSE_REASONS, CLOSE_REASON_LABELS, tellAdvisorByDefault, type StaffCloseKind } from "@/lib/hub/quote-closing";
import type { HeldArgs } from "@/lib/hub/quote-held";
import { QUOTE_STAGES, type QuoteStatus } from "@/lib/hub/quote-stages";
import { stageNeeds, type TimelineStatus } from "@/lib/hub/quote-timeline";
import { keepPage } from "@/lib/keep-page";

/**
 * The small forms behind the stage line and the "More" menu of a request. Each
 * asks only what its step needs, and starts with what was there: what is
 * recorded, or what was just undone.
 */

/** Saves, shows what was refused, and closes the dialog once it worked. */
function useSave(onDone: () => void) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const save = (action: () => Promise<Result>) => {
    setError(null);
    startTransition(async () => {
      const res = await keepPage(action)();
      if (!res.ok) return setError(res.error);
      onDone();
      router.refresh();
    });
  };
  return { save, pending, error, setError };
}

const Problem = ({ text }: { text: string | null }) =>
  text ? (
    <p role="alert" className="mt-4 text-[15px] text-danger">
      {text}
    </p>
  ) : null;

const text = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const AFTER_KEYS = ["deposit_amount", "deposit_due", "deposit_received_on", "balance_amount", "balance_due", "balance_received_on", "booking_number", "note"] as const;
/** Everything recorded so far with one or two things changed: the database keeps the whole set at once. */
const afterWith = (current: Partial<QuoteAfter> | null, change: AfterInput): AfterInput => ({ ...Object.fromEntries(AFTER_KEYS.map((k) => [k, text(current?.[k])])), ...change });

/** Moves the request to a stage: the deposit asks how much and when, the booking asks its number, the others only to confirm. */
export function StageForm({ quoteId, from, to, after, today, onDone }: { quoteId: number; from: QuoteStatus; to: Exclude<TimelineStatus, "quoting">; after: QuoteAfter | null; today: string; onDone: () => void }) {
  const { save, pending, error } = useSave(onDone);
  const needs = stageNeeds(from, to, true);
  const deposit = needs === "deposit";
  const booking = needs === "booking";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const get = (k: string) => String(data.get(k) ?? "").trim();
        save(async () => {
          // Recording the day the deposit arrived moves the request by itself.
          if (deposit && !get("received")) return { ok: false, error: "Choose the day the deposit arrived." };
          const change = { deposit_amount: get("amount"), deposit_received_on: get("received") };
          if (deposit && change.deposit_received_on !== after?.deposit_received_on) return saveQuoteAfter(quoteId, afterWith(after, change));
          const moved = await setQuoteStatus(quoteId, to);
          // That day was recorded before and the request was moved back since: the stage is moved by hand.
          if (deposit) return moved.ok && change.deposit_amount !== text(after?.deposit_amount) ? saveQuoteAfter(quoteId, afterWith(after, change)) : moved;
          return moved.ok && booking && get("number") && get("number") !== after?.booking_number ? saveQuoteAfter(quoteId, afterWith(after, { booking_number: get("number") })) : moved;
        });
      }}
    >
      {deposit ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount, in US dollars" htmlFor="stage-amount" optional>
            <Input id="stage-amount" name="amount" type="number" inputMode="decimal" min={0} step="0.01" defaultValue={text(after?.deposit_amount)} />
          </Field>
          <Field label="Received on" htmlFor="stage-received">
            <Input id="stage-received" name="received" type="date" max={today} defaultValue={after?.deposit_received_on ?? today} />
          </Field>
        </div>
      ) : booking ? (
        <Field label="Booking or confirmation number" htmlFor="stage-number" optional>
          <Input id="stage-number" name="number" maxLength={60} defaultValue={text(after?.booking_number)} />
        </Field>
      ) : (
        <p className="text-[16px] text-body">{needs === "acceptance" ? "The advisor’s acceptance is cleared, and they are told about the new stage." : "The advisor is told about the new stage."}</p>
      )}
      <Problem text={error} />
      <Button type="submit" size="lg" block className="mt-6" loading={pending}>
        {deposit ? "Record the deposit" : `Move to ${QUOTE_STAGES[to].label}`}
      </Button>
    </form>
  );
}

/**
 * A new valid-until date for the quote already sent, without sending a new
 * version. This is how an expired quote becomes one the advisor can accept again.
 */
export function ValidUntilForm({ quoteId, current, start, minDate, onDone }: { quoteId: number; current: string | null; /** The date to begin with, when it differs: what was just undone. */ start?: string | null; minDate: string; onDone: () => void }) {
  const { save, pending, error, setError } = useSave(onDone);
  const first = start ?? current;
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const typed = String(new FormData(e.currentTarget).get("valid_until") ?? "");
        if (!typed) return setError("Choose a date.");
        if (typed === current) return setError("That is already the date. Choose a different one.");
        save(() => setQuoteValidUntil(quoteId, typed));
      }}
    >
      <Field label="Valid until" htmlFor="quote-valid-until">
        <Input id="quote-valid-until" name="valid_until" type="date" min={minDate} defaultValue={first && first >= minDate ? first : ""} aria-invalid={Boolean(error)} />
      </Field>
      <Problem text={error} />
      <Button type="submit" size="lg" block className="mt-6" loading={pending}>
        <Save aria-hidden /> Save date
      </Button>
    </form>
  );
}

/**
 * After acceptance: deposit, balance, booking number and a note. Everything is
 * optional and no amount is suggested: the team types what was agreed.
 */
export function AfterForm({ quoteId, current, today, onDone }: { quoteId: number; current: Partial<QuoteAfter> | null; today: string; onDone: () => void }) {
  const { save, pending, error } = useSave(onDone);
  const v = (k: keyof QuoteAfter) => text(current?.[k]);
  const payment = (key: "deposit" | "balance", title: string) => (
    <fieldset className="grid min-w-0 content-start gap-4">
      <legend className="mb-3 font-ui text-[16px] font-semibold text-ink">{title}</legend>
      <Field label="Amount, in US dollars" htmlFor={`after-${key}-amount`} optional>
        <Input id={`after-${key}-amount`} name={`${key}_amount`} type="number" inputMode="decimal" min={0} step="0.01" defaultValue={v(`${key}_amount`)} />
      </Field>
      <Field label="Due by" htmlFor={`after-${key}-due`} optional>
        <Input id={`after-${key}-due`} name={`${key}_due`} type="date" defaultValue={v(`${key}_due`)} />
      </Field>
      <Field label="Received on" htmlFor={`after-${key}-received`} optional hint={key === "deposit" ? "With a date, the request moves to Deposit." : undefined}>
        <Input id={`after-${key}-received`} name={`${key}_received_on`} type="date" max={today} defaultValue={v(`${key}_received_on`)} />
      </Field>
    </fieldset>
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        save(() => saveQuoteAfter(quoteId, Object.fromEntries(AFTER_KEYS.map((k) => [k, String(data.get(k) ?? "")]))));
      }}
    >
      <div className="grid gap-6 sm:grid-cols-2">
        {payment("deposit", "Deposit")}
        {payment("balance", "Balance")}
      </div>
      <Field label="Booking or confirmation number" htmlFor="after-booking" optional className="mt-5">
        <Input id="after-booking" name="booking_number" maxLength={60} defaultValue={v("booking_number")} />
      </Field>
      <Field label="Short note for the advisor" htmlFor="after-note" optional className="mt-4">
        <Textarea id="after-note" name="note" rows={2} maxLength={500} defaultValue={v("note")} />
      </Field>
      <Problem text={error} />
      <Button type="submit" size="lg" block className="mt-6" loading={pending}>
        <Save aria-hidden /> Save details
      </Button>
    </form>
  );
}

const KIND_HELP: Record<StaffCloseKind, string> = {
  not_now: "The client is not ready. It comes back under “Follow up today” on the date you choose.",
  lost: "It will not go ahead. The reason is kept.",
  booking_cancelled: "The quote was accepted and the booking is now cancelled.",
};

/**
 * "Close this request" for the team. Which ways are offered depends on the
 * stage (`kinds`): an accepted request can only be closed as "The booking was
 * cancelled". `start`: what was typed before it was undone.
 */
export function CloseForm({ quoteId, kinds, start, minDate, onDone }: { quoteId: number; kinds: StaffCloseKind[]; start?: HeldArgs; minDate: string; onDone: () => void }) {
  const { save, pending, error, setError } = useSave(onDone);
  const first = start?.kind && kinds.includes(start.kind) ? start.kind : kinds.length === 1 ? kinds[0] : "";
  const [kind, setKind] = useState<StaffCloseKind | "">(first);
  const [tell, setTell] = useState(start?.tell ?? (first ? tellAdvisorByDefault(first) : false));
  return (
    <form
      noValidate
      onChange={() => setError(null)}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const followUp = String(data.get("follow_up") ?? "");
        const reason = String(data.get("reason") ?? "");
        const note = String(data.get("note") ?? "");
        if (!kind) return setError("Choose how to close it.");
        if (kind === "not_now" && !followUp) return setError("Choose the date to follow up.");
        if (kind === "lost" && !reason) return setError("Choose a reason from the list.");
        if (kind === "lost" && reason === "other" && !note.trim()) return setError("Say in a few words why it was lost.");
        save(() => closeQuoteAsStaff(quoteId, { kind, reason, note, follow_up: followUp, tell }));
      }}
    >
      <fieldset>
        <legend className="sr-only">How to close it</legend>
        <div className="space-y-2">
          {kinds.map((k) => (
            <label key={k} className="flex cursor-pointer items-start gap-3 rounded-md border border-line px-4 py-3 has-[:checked]:border-ink has-[:checked]:bg-sunken has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink">
              <input
                type="radio"
                name="kind"
                value={k}
                checked={kind === k}
                onChange={() => {
                  setKind(k);
                  setTell(tellAdvisorByDefault(k));
                }}
                className="mt-0.5 size-5 shrink-0 accent-[var(--color-ink)]"
              />
              <span className="min-w-0">
                <span className="block font-ui text-[16px] font-semibold text-ink">{CLOSE_KIND_LABELS[k]}</span>
                <span className="mt-0.5 block text-[15px] text-body">{KIND_HELP[k]}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {kind === "not_now" ? (
        <Field label="Follow up on" htmlFor="close-follow-up" className="mt-5">
          <Input id="close-follow-up" name="follow_up" type="date" min={minDate} defaultValue={text(start?.follow_up)} />
        </Field>
      ) : null}
      {kind === "lost" || kind === "booking_cancelled" ? (
        <Field label="Reason" htmlFor="close-reason" className="mt-5" optional={kind === "booking_cancelled"}>
          <NativeSelect id="close-reason" name="reason" defaultValue={text(start?.reason)}>
            <option value="">Choose a reason</option>
            {CLOSE_REASONS.map((r) => (
              <option key={r} value={r}>
                {CLOSE_REASON_LABELS[r]}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      {kind ? (
        <>
          <Field label="Note for the team" htmlFor="close-note" className="mt-4" optional hint="The advisor does not see it.">
            <Textarea id="close-note" name="note" rows={3} maxLength={500} defaultValue={text(start?.note)} />
          </Field>
          <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-3 text-[16px] font-semibold text-ink">
            <input type="checkbox" checked={tell} onChange={(e) => setTell(e.target.checked)} className="size-5 shrink-0 accent-[var(--color-ink)]" />
            Tell the advisor
          </label>
        </>
      ) : null}
      <Problem text={error} />
      <Button type="submit" size="lg" block className="mt-5" loading={pending}>
        Close request
      </Button>
    </form>
  );
}

/** A closed request goes back to the stage it was closed from. */
export function ReopenForm({ quoteId, start, onDone }: { quoteId: number; start?: string | null; onDone: () => void }) {
  const { save, pending, error } = useSave(onDone);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const message = String(new FormData(e.currentTarget).get("message") ?? "");
        save(() => reopenQuote(quoteId, message));
      }}
    >
      <Field label="Message for the advisor" htmlFor="reopen-message" optional>
        <Textarea id="reopen-message" name="message" rows={4} maxLength={4000} defaultValue={text(start)} />
      </Field>
      <Problem text={error} />
      <Button type="submit" size="lg" block className="mt-6" loading={pending}>
        <RotateCcw aria-hidden /> Reopen this request
      </Button>
    </form>
  );
}

export function RetryCrm({ quoteId }: { quoteId: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="secondary"
      size="sm"
      loading={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await keepPage(retryQuoteCrm)(quoteId);
          if (!res.ok) notify.error("Could not try again", { description: res.error });
          else {
            notify.info("Trying again. Reload in a few seconds to see the result.");
            router.refresh();
          }
        })
      }
    >
      <RefreshCw aria-hidden /> Try again
    </Button>
  );
}

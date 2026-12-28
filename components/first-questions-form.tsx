"use client";

import { useActionState } from "react";
import { answerFirstQuestions, dismissQuestionsCard } from "@/app/actions/intake";
import { ActionForm } from "@/components/action-form";
import { FormError } from "@/components/auth-forms";
import { Button } from "@/components/ui/button";
import { keepValues } from "@/components/ui/form";
import { CLIENT_OPTIONS, CLIENT_QUESTION, SOLD_OPTIONS, SOLD_QUESTION } from "@/lib/hub/intake";
import { keepPage } from "@/lib/keep-page";

function Choices({ name, legend, options, error }: { name: string; legend: string; options: { value: string; label: string }[]; error?: string }) {
  return (
    <fieldset className="space-y-2" aria-invalid={!!error} aria-describedby={error ? `${name}-error` : undefined}>
      <legend className="block font-ui text-[16px] font-semibold text-ink">{legend}</legend>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {options.map((o) => (
          <label
            key={o.value}
            className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-control bg-card px-4 py-3 has-checked:border-ink has-checked:shadow-[0_0_0_1px_var(--xm-ink)] sm:min-w-36"
          >
            <input type="radio" name={name} value={o.value} required className="size-5 shrink-0 accent-primary" />
            <span className="font-ui text-[16px] font-semibold text-ink">{o.label}</span>
          </label>
        ))}
      </div>
      {error ? (
        <p id={`${name}-error`} className="text-[15px] text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

/**
 * The two short questions. On /welcome a new advisor answers them once after
 * signing up; on the Profile page (`optional`) an older account may answer or close them.
 */
export function FirstQuestionsForm({ next, optional }: { next: string; optional?: boolean }) {
  const [state, action, pending] = useActionState(keepPage(answerFirstQuestions), undefined);
  const fe = state?.fieldErrors ?? {};
  return (
    <div className="space-y-4">
      <form action={action} onSubmit={keepValues(action)} className="space-y-6" noValidate>
        <input type="hidden" name="next" value={next} />
        <FormError state={state} />
        <Choices name="sold_costa_rica" legend={SOLD_QUESTION} options={SOLD_OPTIONS} error={fe.sold_costa_rica} />
        <Choices name="has_client_now" legend={CLIENT_QUESTION} options={CLIENT_OPTIONS} error={fe.has_client_now} />
        <Button type="submit" size="lg" block={!optional} loading={pending}>
          {optional ? "Save my answers" : "Continue"}
        </Button>
      </form>
      {optional ? (
        <ActionForm action={dismissQuestionsCard}>
          <button type="submit" className="xm-link text-[15px]">
            No thanks, hide these questions
          </button>
        </ActionForm>
      ) : null}
    </div>
  );
}

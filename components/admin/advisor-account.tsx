"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, Plus, X } from "lucide-react";
import { addAdvisorEmail, removeAdvisorEmail, verifyAdvisorNow } from "@/app/actions/quote-staff";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { notify } from "@/components/ui/toast";
import { keepPage } from "@/lib/keep-page";

/** "Verify now": the team vouches for an advisor it knows, with the details it already has. */
export function VerifyNow({ userId }: { userId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="secondary"
      size="sm"
      loading={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await keepPage(verifyAdvisorNow)(userId);
          if (!res.ok) notify.error("They were not verified", { description: res.error });
          else {
            notify.success("Verified. They can now use the whole Hub.");
            router.refresh();
          }
        })
      }
    >
      <BadgeCheck aria-hidden /> Verify now
    </Button>
  );
}

/** Second addresses: the team finds this account by any of them. Hub emails keep going to the main one. */
export function SecondEmails({ userId, emails, canChange }: { userId: string; emails: { id: number; email: string }[]; canChange: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div>
      {emails.length ? (
        <ul className="mb-4 divide-y divide-line">
          {emails.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 py-1">
              <span className="min-w-0 text-[15px] break-all text-ink">{e.email}</span>
              {canChange ? (
                <button
                  type="button"
                  disabled={pending}
                  aria-label={`Remove ${e.email}`}
                  onClick={() =>
                    startTransition(async () => {
                      const res = await keepPage(removeAdvisorEmail)(userId, e.id);
                      if (!res.ok) notify.error("The address was not removed", { description: res.error });
                      else router.refresh();
                    })
                  }
                  className="grid size-11 shrink-0 place-items-center rounded-pill text-muted hover:bg-sunken hover:text-ink"
                >
                  <X aria-hidden className="size-5 stroke-[2]" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-4 text-[15px] text-muted">None. Add one when this advisor also writes from another address.</p>
      )}
      {canChange ? (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            startTransition(async () => {
              const res = await keepPage(addAdvisorEmail)(userId, value);
              if (!res.ok) return setError(res.error);
              setValue("");
              router.refresh();
            });
          }}
        >
          <Field label="Add a second address" htmlFor="second-email" error={error}>
            <Input id="second-email" type="email" inputMode="email" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={Boolean(error)} />
          </Field>
          <Button type="submit" variant="secondary" size="sm" loading={pending} disabled={!value.trim()} className="mt-3">
            <Plus aria-hidden /> Add address
          </Button>
        </form>
      ) : null}
    </div>
  );
}

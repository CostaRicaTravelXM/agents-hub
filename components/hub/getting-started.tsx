import Link from "next/link";
import { Check, ChevronRight } from "lucide-react";
import { hideGettingStarted } from "@/app/actions/tours";
import { ActionForm } from "@/components/action-form";
import type { FirstSteps } from "@/lib/hub/tour-state";

const STEPS: { key: keyof FirstSteps; label: string; href: string }[] = [
  { key: "profile", label: "Finish your profile", href: "/profile/complete?next=/dashboard" },
  { key: "masterclass", label: "Open your first masterclass", href: "/courses" },
  { key: "quote", label: "Request your first quote", href: "/quotes/new" },
];

/** The first three things to do in the Hub, under the greeting on Home. Not one of the sections of Admin > Home: it leaves by itself. */
export function GettingStarted({ steps }: { steps: FirstSteps }) {
  return (
    <section aria-labelledby="getting-started" data-getting-started className="xm-reveal mb-8 rounded-lg bg-card p-5 shadow-card md:mb-10 md:p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="getting-started" className="font-ui text-[20px] leading-snug font-semibold text-ink">
            Getting started
          </h2>
          <p className="mt-1 text-[16px] text-body">
            {STEPS.filter((s) => steps[s.key]).length} of {STEPS.length} done
          </p>
        </div>
        <ActionForm action={hideGettingStarted}>
          <button type="submit" className="-mt-2 -mr-2 inline-flex min-h-11 items-center rounded-md px-2 font-ui text-[15px] font-semibold text-link hover:text-link-hover">
            Hide<span className="sr-only"> this card</span>
          </button>
        </ActionForm>
      </div>
      <ul className="mt-3 divide-y divide-line">
        {STEPS.map(({ key, label, href }) => (
          <li key={key} data-first-step={key} data-done={steps[key] || undefined}>
            {steps[key] ? (
              <p className="flex min-h-14 items-center gap-3 text-[17px] text-muted">
                <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-pill bg-olive text-white">
                  <Check className="size-5 stroke-[2.5]" />
                </span>
                <span>
                  {label}
                  <span className="sr-only">: done</span>
                </span>
              </p>
            ) : (
              <Link href={href} className="flex min-h-14 items-center gap-3 font-ui text-[17px] font-semibold text-ink hover:text-link">
                <span aria-hidden className="size-8 shrink-0 rounded-pill border-2 border-control" />
                <span className="min-w-0 flex-1">{label}</span>
                <ChevronRight aria-hidden className="size-5 shrink-0 stroke-[2] text-muted" />
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

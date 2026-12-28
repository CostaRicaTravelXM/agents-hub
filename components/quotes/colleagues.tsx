"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { UserRoundPlus, X } from "lucide-react";
import { addQuoteColleague, removeQuoteColleague } from "@/app/actions/quote-colleagues";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { notify } from "@/components/ui/toast";
import { MAX_COLLEAGUES } from "@/lib/hub/quote-colleagues";
import { keepPage } from "@/lib/keep-page";

export type ColleagueRow = { id: number; email: string; name: string | null; addedByStaff: boolean; addedByName: string | null };

/**
 * Who is in copy on a request, with a way to add and remove people. The same
 * on the advisor's page ("Keep a colleague in the loop") and in Admin
 * ("People in copy"); only the words differ.
 */
export function QuoteColleagues({ quoteId, people, side, canEdit, open }: { quoteId: number; people: ColleagueRow[]; side: "advisor" | "staff"; canEdit: boolean; open: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const full = people.length >= MAX_COLLEAGUES;
  const addedBy = (p: ColleagueRow) => (side === "advisor" ? (p.addedByStaff ? "Added by TravelXM" : "Added by you") : p.addedByStaff ? `Added by ${p.addedByName || "the team"}` : "Added by the advisor");

  const add = () => {
    setError(null);
    startTransition(async () => {
      const res = await keepPage(addQuoteColleague)(quoteId, email, name);
      if (!res.ok) return setError(res.error);
      notify.success(`${name.trim() || email.trim()} is in copy. We sent them an email with a link to read the quote.`);
      setEmail("");
      setName("");
      router.refresh();
    });
  };
  const remove = (p: ColleagueRow) =>
    startTransition(async () => {
      const res = await keepPage(removeQuoteColleague)(quoteId, p.id);
      if (!res.ok) {
        notify.error("They were not removed", { description: res.error });
        return;
      }
      notify.success(`${p.name || p.email} is no longer in copy. Their link has stopped working.`);
      router.refresh();
    });

  return (
    <div data-colleagues>
      {people.length ? (
        <ul className="divide-y divide-line border-y border-line">
          {people.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-[16px] break-all text-ink">
                  {p.name ? <span className="font-semibold break-normal">{p.name} · </span> : null}
                  {p.email}
                </p>
                <p className="text-[15px] text-muted">{addedBy(p)}</p>
              </div>
              {canEdit ? (
                <button type="button" disabled={pending} onClick={() => remove(p)} aria-label={`Remove ${p.name || p.email} from copy`} className="grid size-11 shrink-0 place-items-center rounded-pill text-body transition-colors duration-120 hover:bg-sunken hover:text-ink disabled:opacity-50">
                  <X aria-hidden className="size-5 stroke-[2]" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[16px] text-muted">{side === "advisor" ? "Nobody else gets the emails about this quote yet." : "Nobody is in copy on this request."}</p>
      )}

      {canEdit && open && !full ? (
        <form
          className="mt-5 grid gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (email.trim()) add();
          }}
        >
          <Field label="Their email address" htmlFor={`colleague-email-${quoteId}`} error={error}>
            <Input id={`colleague-email-${quoteId}`} type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={Boolean(error)} />
          </Field>
          <Field label="Their name" htmlFor={`colleague-name-${quoteId}`} optional>
            <Input id={`colleague-name-${quoteId}`} autoComplete="off" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <div>
            <Button type="submit" variant="secondary" loading={pending} disabled={!email.trim()}>
              <UserRoundPlus aria-hidden /> Add to copy
            </Button>
          </div>
        </form>
      ) : null}
      {canEdit && open && full ? <p className="mt-4 text-[15px] text-muted">Up to {MAX_COLLEAGUES} people can be in copy. Remove one to add another.</p> : null}
      {canEdit && !open ? <p className="mt-4 text-[15px] text-muted">This request is closed, so nobody can be added.</p> : null}
      <p className="mt-4 text-[15px] text-muted">
        {side === "advisor"
          ? "They get the same emails as you, with a link that only reads this quote. Only you can answer it, and they can stop the emails at any time."
          : "They get the advisor’s emails about this request, each with their own link that only reads it. They cannot accept, and can stop the emails themselves. If they answer the email, their answer shows in the conversation with their name."}
      </p>
    </div>
  );
}

"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Calculator, Pencil, StickyNote } from "lucide-react";
import { setQuoting } from "@/app/actions/quote-desk";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { notify } from "@/components/ui/toast";
import type { Quoting } from "@/lib/hub/quote-timeline";
import { keepPage } from "@/lib/keep-page";
import { cn, formatDate } from "@/lib/utils";

/**
 * Starts "Quoting", or changes its note: one small question, what the quote is
 * waiting for. Only the team sees the stage and the note.
 */
export function QuotingDialog({ quoteId, title, quoting, open, onClose, onSaved }: { quoteId: number; /** The trip, when the page behind shows many. */ title?: string; /** Null: it starts now. */ quoting: Quoting | null; open: boolean; onClose: () => void; onSaved?: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(v) => (v ? null : onClose())}>
      {open ? (
        <DialogContent title={quoting ? "Note while quoting" : "Start quoting"} description={title} side="sheet">
          <QuotingForm quoteId={quoteId} quoting={quoting} onDone={() => { onClose(); onSaved?.(); }} />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function QuotingForm({ quoteId, quoting, onDone }: { quoteId: number; quoting: Quoting | null; onDone: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const note = String(new FormData(e.currentTarget).get("note") ?? "");
        startTransition(async () => {
          setError(null);
          const r = await keepPage(setQuoting)(quoteId, true, note);
          if (!r.ok) return setError(r.error);
          notify.success(quoting ? "Note saved." : "This request is in Quoting now.");
          router.refresh();
          onDone();
        });
      }}
    >
      <Field label="What are you working on or waiting for?" htmlFor="quoting-note" optional error={error ?? undefined} hint="Only the team sees it.">
        <Textarea id="quoting-note" name="note" rows={3} maxLength={300} defaultValue={quoting?.note ?? ""} placeholder="Waiting for the hotel to send its price." aria-invalid={Boolean(error)} />
      </Field>
      <Button type="submit" size="lg" block className="mt-6" loading={pending}>
        {quoting ? null : <Calculator aria-hidden />} {quoting ? "Save note" : "Start quoting"}
      </Button>
    </form>
  );
}

/** The note where the work is: on the card of the board and on the request. Pressing it changes it. */
export function QuotingNote({ quoting, onEdit, className }: { quoting: Quoting; onEdit?: () => void; className?: string }) {
  const box = cn("flex w-full items-start gap-2 rounded-md bg-toucan/25 px-3 py-2 text-left text-[15px]", className);
  const body = (
    <>
      <StickyNote aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-ink" />
      <span className="min-w-0 flex-1">
        <span className={cn("block break-words whitespace-pre-line", quoting.note ? "text-ink" : "font-semibold text-ink")}>{quoting.note ?? (onEdit ? "Add a note" : "No note")}</span>
        <span className="mt-0.5 block text-body">{quoting.by ? `${quoting.by} · ` : ""}since {formatDate(quoting.since, { month: "short", day: "numeric" })}</span>
      </span>
    </>
  );
  if (!onEdit)
    return (
      <div data-quoting-note className={box}>
        {body}
      </div>
    );
  return (
    <button type="button" data-quoting-note onClick={onEdit} className={cn(box, "relative z-10 min-h-11 transition-[outline-color] duration-120 ease-standard outline-2 outline-transparent hover:outline-ink")}>
      {body}
      <Pencil aria-hidden className="mt-0.5 size-4 shrink-0 stroke-[2] text-ink" />
      {quoting.note ? <span className="sr-only">Change the note</span> : null}
    </button>
  );
}

"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Link2, RefreshCw, Send } from "lucide-react";
import { retryQuoteCrm, sendQuoteProposal, setQuoteStatus } from "@/app/actions/quotes";
import { Uploader } from "@/components/admin/uploader";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/form";
import { notify } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { QUOTE_STAGES, QUOTE_STATUSES, type QuoteStatus } from "@/lib/hub/quote-stages";

/** Change the stage. Zoho follows, and the advisor is told in the Hub and by email. */
export function StageControl({ quoteId, status }: { quoteId: number; status: QuoteStatus }) {
  const router = useRouter();
  const [value, setValue] = useState<QuoteStatus>(status);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const res = await setQuoteStatus(quoteId, value);
          if (!res.ok) notify.error("The stage was not changed", { description: res.error });
          else {
            notify.success(`Moved to ${QUOTE_STAGES[value].label}. The advisor has been told.`);
            router.refresh();
          }
        });
      }}
    >
      <Field label="Stage" htmlFor="quote-stage" className="min-w-[220px] flex-1">
        <NativeSelect id="quote-stage" value={value} onChange={(e) => setValue(e.target.value as QuoteStatus)}>
          {QUOTE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {QUOTE_STAGES[s].label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Button type="submit" variant="secondary" loading={pending} disabled={value === status} className="h-13">
        Change stage
      </Button>
    </form>
  );
}

const modeTab = "inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-sm px-2 whitespace-nowrap font-ui text-[15px] font-semibold transition-colors duration-120 ease-standard";

/**
 * Send the quote. Two ways, one at a time: upload the PDF, or paste a link (the
 * Travefy proposal). The total and the valid-until date are shown to the advisor.
 */
export function ProposalForm({ quoteId, hasProposal }: { quoteId: number; hasProposal: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"file" | "link">("file");
  const [file, setFile] = useState<{ key: string; name: string; size: number } | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        const url = String(data.get("url") ?? "").trim();
        setError(null);
        if (mode === "file" && !file) return setError("Upload the PDF first.");
        if (mode === "link" && !url) return setError("Paste the link to the quote.");
        startTransition(async () => {
          const res = await sendQuoteProposal(quoteId, {
            url: mode === "link" ? url : undefined,
            file: mode === "file" && file ? { key: file.key, name: file.name } : null,
            total_price: String(data.get("total_price") ?? ""),
            valid_until: String(data.get("valid_until") ?? ""),
            note: String(data.get("note") ?? ""),
          });
          if (!res.ok) {
            setError(res.error);
            return;
          }
          form.reset();
          setFile(null);
          notify.success("Quote sent. The advisor has been told in the Hub and by email.");
          router.refresh();
        });
      }}
    >
      <div className="sm:col-span-2 xl:col-span-1">
        <div role="group" aria-label="How to send the quote" className="mb-4 flex gap-1 rounded-md border border-line bg-sunken p-1">
          <button type="button" aria-pressed={mode === "file"} onClick={() => (setMode("file"), setError(null))} className={cn(modeTab, mode === "file" ? "bg-card text-ink shadow-card" : "text-body hover:text-ink")}>
            <FileUp aria-hidden className="size-5 stroke-[1.75]" /> Upload a PDF
          </button>
          <button type="button" aria-pressed={mode === "link"} onClick={() => (setMode("link"), setError(null))} className={cn(modeTab, mode === "link" ? "bg-card text-ink shadow-card" : "text-body hover:text-ink")}>
            <Link2 aria-hidden className="size-5 stroke-[1.75]" /> Paste a link
          </button>
        </div>
        {mode === "file" ? (
          <Uploader
            kind="quote"
            scope={`q${quoteId}`}
            label="The quote, as a PDF"
            hint="One PDF, up to 50 MB. Only this advisor and the team can open it."
            current={file}
            onUploaded={(u) => (setFile({ key: u.key, name: u.name, size: u.size }), setError(null))}
            onClear={() => setFile(null)}
          />
        ) : (
          <Field label="Link to the quote" htmlFor="proposal-url" hint="The Travefy proposal, or any page that starts with https://">
            <Input id="proposal-url" name="url" type="url" inputMode="url" placeholder="https://" aria-invalid={Boolean(error)} />
          </Field>
        )}
        {error ? (
          <p role="alert" className="mt-2 text-[15px] text-danger">
            {error}
          </p>
        ) : null}
      </div>
      <Field label="Total, in US dollars" htmlFor="proposal-total" optional>
        <Input id="proposal-total" name="total_price" type="number" inputMode="decimal" min={0} step="0.01" />
      </Field>
      <Field label="Valid until" htmlFor="proposal-valid" optional>
        <Input id="proposal-valid" name="valid_until" type="date" />
      </Field>
      <Field label="Note for the advisor" htmlFor="proposal-note" optional className="sm:col-span-2 xl:col-span-1">
        <Textarea id="proposal-note" name="note" rows={3} maxLength={2000} />
      </Field>
      <div className="sm:col-span-2 xl:col-span-1">
        <Button type="submit" loading={pending}>
          <Send aria-hidden /> {hasProposal ? "Send new version" : "Send quote"}
        </Button>
      </div>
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
          const res = await retryQuoteCrm(quoteId);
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

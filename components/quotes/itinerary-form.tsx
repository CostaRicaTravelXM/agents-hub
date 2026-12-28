"use client";

import { FileUp, Link2, Plus, Trash2 } from "lucide-react";
import { Uploader } from "@/components/admin/uploader";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { MAX_OPTIONS } from "@/lib/hub/quote-options";
import { addItinerary, removeItinerary, type Doc, type Itinerary, type QuoteDraft } from "@/lib/hub/quote-draft";
import { cn } from "@/lib/utils";

const tab = "inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-sm px-2 font-ui text-[15px] font-semibold whitespace-nowrap transition-colors duration-120 ease-standard";

/** A PDF or a link, one at a time. `onChange` is given only what changed: an upload can end after other fields were typed. */
function DocPicker({ id, scope, label, group, value, onChange }: { id: string; scope: string; label: string; group: string; value: Doc; onChange: (patch: Partial<Doc>) => void }) {
  const modes = [
    { mode: "file", icon: FileUp, text: "Upload a PDF" },
    { mode: "link", icon: Link2, text: "Paste a link" },
  ] as const;
  return (
    <div>
      <div role="group" aria-label={group} className="mb-3 flex gap-1 rounded-md border border-line bg-sunken p-1">
        {modes.map(({ mode, icon: Icon, text }) => (
          <button key={mode} type="button" aria-pressed={value.mode === mode} onClick={() => onChange({ mode })} className={cn(tab, value.mode === mode ? "bg-card text-ink shadow-card" : "text-body hover:text-ink")}>
            <Icon aria-hidden className="size-5 shrink-0 stroke-[1.75]" /> {text}
          </button>
        ))}
      </div>
      {value.mode === "file" ? (
        <Uploader kind="quote" scope={scope} label={label} hint="One PDF, up to 50 MB." current={value.file} onUploaded={(u) => onChange({ file: { key: u.key, name: u.name, size: u.size } })} onClear={() => onChange({ file: null })} />
      ) : (
        <Field label={label} htmlFor={id} hint="Starts with https://">
          <Input id={id} type="url" inputMode="url" placeholder="https://" value={value.url} onChange={(e) => onChange({ url: e.target.value })} />
        </Field>
      )}
    </div>
  );
}

function Total({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Total, in US dollars" htmlFor={id} optional>
      <Input id={id} type="number" inputMode="decimal" min={0} step="0.01" value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/**
 * The fields of a quote: one itinerary, and "Add another itinerary" up to four.
 * The same on the request page and on "New request for an advisor". `allowMany`
 * is off once a quote is accepted: a revision is one document.
 */
export function ItineraryFields({ value, onChange, scope, minDate, allowMany = true }: { value: QuoteDraft; onChange: (change: (now: QuoteDraft) => QuoteDraft) => void; /** Where uploads are filed. */ scope: string; minDate: string; allowMany?: boolean }) {
  const many = value.items.length > 1;
  const setItem = (id: number, patch: Partial<Itinerary>) => onChange((d) => ({ ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
  const [one] = value.items;
  return (
    <div className="@container space-y-5">
      {many ? (
        <>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[16px] text-ink">
            <input type="checkbox" checked={value.oneDoc} onChange={(e) => onChange((d) => ({ ...d, oneDoc: e.target.checked }))} className="size-5 shrink-0 accent-[var(--color-ink)]" />
            One document for all the itineraries
          </label>
          {value.oneDoc ? <DocPicker id="quote-shared-url" scope={scope} label="The quote with all the itineraries" group="How to add the document" value={value.shared} onChange={(p) => onChange((d) => ({ ...d, shared: { ...d.shared, ...p } }))} /> : null}
          <div className="grid gap-4 @3xl:grid-cols-2">
            {value.items.map((o, n) => (
              <fieldset key={o.id} className="min-w-0 rounded-md border border-line p-4">
                <legend className="px-1 font-ui text-[16px] font-semibold text-ink">Itinerary {n + 1}</legend>
                <div className="space-y-4">
                  <Field label="Name" htmlFor={`quote-name-${o.id}`}>
                    <Input id={`quote-name-${o.id}`} placeholder="For example: Arenal + Guanacaste" value={o.name} maxLength={80} onChange={(e) => setItem(o.id, { name: e.target.value })} />
                  </Field>
                  {value.oneDoc ? null : <DocPicker id={`quote-url-${o.id}`} scope={scope} label={`Document for itinerary ${n + 1}`} group={`How to add itinerary ${n + 1}`} value={o} onChange={(p) => setItem(o.id, p)} />}
                  <Total id={`quote-total-${o.id}`} value={o.total} onChange={(total) => setItem(o.id, { total })} />
                  <Field label="One-line note" htmlFor={`quote-line-${o.id}`} optional>
                    <Input id={`quote-line-${o.id}`} value={o.note} maxLength={200} onChange={(e) => setItem(o.id, { note: e.target.value })} />
                  </Field>
                  <Button type="button" variant="ghost" size="sm" onClick={() => onChange((d) => removeItinerary(d, o.id))}>
                    <Trash2 aria-hidden /> Remove itinerary {n + 1}
                  </Button>
                </div>
              </fieldset>
            ))}
          </div>
        </>
      ) : (
        <DocPicker id="quote-url" scope={scope} label={one.mode === "file" ? "The quote, as a PDF" : "Link to the quote"} group="How to send the quote" value={one} onChange={(p) => setItem(one.id, p)} />
      )}
      {allowMany && value.items.length < MAX_OPTIONS ? (
        <Button type="button" variant="secondary" onClick={() => onChange(addItinerary)}>
          <Plus aria-hidden /> Add another itinerary
        </Button>
      ) : null}
      <div className="grid gap-4 @lg:grid-cols-2">
        {many ? null : <Total id="quote-total" value={one.total} onChange={(total) => setItem(one.id, { total })} />}
        <Field label="Valid until" htmlFor="quote-valid" optional>
          <Input id="quote-valid" type="date" min={minDate} value={value.valid} onChange={(e) => onChange((d) => ({ ...d, valid: e.target.value }))} />
        </Field>
      </div>
      <Field label="Note for the advisor" htmlFor="quote-note" optional>
        <Textarea id="quote-note" rows={3} maxLength={2000} value={value.note} onChange={(e) => onChange((d) => ({ ...d, note: e.target.value }))} />
      </Field>
    </div>
  );
}

"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { deleteReport, saveReport } from "@/app/actions/reports";
import { Checkbox, Field, Input, NativeSelect, Switch, Textarea } from "@/components/ui/form";
import { notify } from "@/components/ui/toast";
import { FormFooter } from "@/components/admin/hub-form-bits";
import { SECTIONS, SECTION_LABEL, type Section } from "@/lib/reports/build";
import { FREQUENCIES, FREQUENCY_LABEL, WEEKDAYS, formatClose, nextClose, type Frequency } from "@/lib/reports/schedule";
import type { Tables } from "@/lib/database.types";

type Schedule = Tables<"hub_report_schedules">;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_RECIPIENTS = 20;

/** Type an address and press Enter, a comma or a space; pasting a list adds them all. */
function RecipientsField({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const add = (raw: string) => {
    const parts = raw
      .split(/[\s,;]+/)
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean);
    if (!parts.length) return true;
    const bad = parts.find((p) => !EMAIL.test(p));
    if (bad) {
      setError(`“${bad}” is not a valid email address.`);
      return false;
    }
    const next = [...new Set([...value, ...parts])];
    if (next.length > MAX_RECIPIENTS) {
      setError(`A report can go to ${MAX_RECIPIENTS} addresses at most.`);
      return false;
    }
    setError(null);
    setDraft("");
    onChange(next);
    return true;
  };

  return (
    <Field label="Send to" htmlFor={id} error={error} hint="Type an email address and press Enter. They do not need a Hub account. Everyone on the list sees who else received it.">
      {value.length ? (
        <ul className="flex flex-wrap gap-2" aria-label="Recipients">
          {value.map((email) => (
            <li key={email} className="inline-flex min-h-9 items-center gap-1 rounded-pill bg-sunken py-1 pr-1 pl-3.5 font-ui text-[15px] font-medium text-ink">
              <span className="break-all">{email}</span>
              <button
                type="button"
                aria-label={`Remove ${email}`}
                onClick={() => onChange(value.filter((v) => v !== email))}
                className="grid size-7 shrink-0 place-items-center rounded-pill text-muted hover:bg-card hover:text-ink"
              >
                <X aria-hidden className="size-4 stroke-[2]" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Input
        id={id}
        type="email"
        inputMode="email"
        autoComplete="off"
        placeholder="name@travelxm.com"
        value={draft}
        aria-invalid={error ? true : undefined}
        onChange={(e) => {
          setDraft(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "," || e.key === " ") {
            e.preventDefault();
            add(draft);
          } else if (e.key === "Backspace" && !draft && value.length) {
            onChange(value.slice(0, -1));
          }
        }}
        onPaste={(e) => {
          const text = e.clipboardData.getData("text");
          if (/[\s,;]/.test(text.trim())) {
            e.preventDefault();
            add(text);
          }
        }}
        onBlur={() => add(draft)}
      />
    </Field>
  );
}

export function ReportForm({ item, categories }: { item?: Schedule; categories: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState(item?.name ?? "");
  const [frequency, setFrequency] = useState<Frequency>((item?.frequency as Frequency) ?? "semimonthly");
  const [weekday, setWeekday] = useState(item?.weekday ?? 5);
  const [category, setCategory] = useState(item ? (item.category_id ?? "") : (categories.find((c) => c.name === "Masterclasses")?.id ?? ""));
  const [sections, setSections] = useState<Section[]>((item?.sections as Section[]) ?? ["graduates", "completions", "courses"]);
  const [recipients, setRecipients] = useState<string[]>(item?.recipients ?? []);
  const [note, setNote] = useState(item?.note ?? "");
  const [enabled, setEnabled] = useState(item?.enabled ?? true);
  const [error, setError] = useState<string | null>(null);
  // Worked out in the browser on purpose: "next send" depends on the moment the page is looked at.
  const [now] = useState(() => new Date());

  const submit = () =>
    start(async () => {
      setError(null);
      const r = await saveReport(item?.id ?? null, { name, frequency, weekday, category_id: category || null, sections, recipients, note, enabled });
      if (!r.ok) {
        setError(r.error);
        return void notify.error("Not saved", { description: r.error });
      }
      notify.success(item ? "Report saved" : "Report created");
      if (!item && r.data) router.push(`/admin/reports/${r.data.id}`);
    });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-6"
      noValidate
    >
      <Field label="Report name" htmlFor="report-name" hint="Shown as the email subject and its title.">
        <Input id="report-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Masterclass completions" />
      </Field>

      <div className={frequency === "weekly" ? "grid gap-5 sm:grid-cols-[minmax(0,1fr)_200px]" : undefined}>
        <Field label="How often" htmlFor="report-frequency">
          <NativeSelect id="report-frequency" value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
            {FREQUENCIES.map((f) => (
              <option key={f} value={f}>
                {FREQUENCY_LABEL[f]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {frequency === "weekly" ? (
          <Field label="On" htmlFor="report-weekday">
            <NativeSelect id="report-weekday" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
              {WEEKDAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </NativeSelect>
          </Field>
        ) : null}
      </div>
      <p className="-mt-2 text-[15px] text-muted">
        Goes out at 6 pm Costa Rica time and covers everything since the report before it. Next one: <strong className="font-semibold text-ink" suppressHydrationWarning>{formatClose(nextClose({ frequency, weekday }, now))}</strong>.
      </p>

      <Field label="Courses in the report" htmlFor="report-category" hint="Only published courses count. “Completed everything” means every course in this choice.">
        <NativeSelect id="report-category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All courses</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
      </Field>

      <fieldset>
        <legend className="mb-3 font-ui text-[15px] font-semibold text-ink">What it shows</legend>
        <div className="space-y-3">
          {SECTIONS.map((s) => (
            <label key={s} className="flex cursor-pointer items-start gap-3">
              <Checkbox
                className="mt-0.5"
                checked={sections.includes(s)}
                onCheckedChange={(on) => setSections(SECTIONS.filter((x) => (x === s ? on === true : sections.includes(x))))}
              />
              <span>
                <span className="block font-ui text-[15px] font-semibold text-ink">{SECTION_LABEL[s].title}</span>
                <span className="block text-[15px] text-muted">{SECTION_LABEL[s].hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <RecipientsField value={recipients} onChange={setRecipients} />

      <Field label="Opening note" htmlFor="report-note" optional hint="A line of your own at the top of every email.">
        <Textarea id="report-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      </Field>

      <label className="flex cursor-pointer items-center gap-3">
        <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Send this report automatically" />
        <span className="font-ui text-[15px] font-semibold text-ink">{enabled ? "Sends automatically" : "Paused: nothing is sent until you turn it on"}</span>
      </label>

      <FormFooter
        pending={pending}
        saveLabel={item ? "Save report" : "Create report"}
        error={error}
        onDelete={item ? () => deleteReport(item.id) : undefined}
        deleteTitle={item ? `Delete “${item.name}”?` : undefined}
        deleteBody="It stops being sent and its history is removed. This cannot be undone."
        afterDelete="/admin/reports"
      />
    </form>
  );
}

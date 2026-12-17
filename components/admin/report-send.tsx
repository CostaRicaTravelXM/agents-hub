"use client";

import { useState, useTransition } from "react";
import { Download, FlaskConical, Send } from "lucide-react";
import { sendReport, setReportEnabled } from "@/app/actions/reports";
import { Button } from "@/components/ui/button";
import { NativeSelect, Switch } from "@/components/ui/form";
import { DateRangePicker, formatDayString, type DayRange } from "@/components/ui/date-range";
import { Confirm } from "@/components/ui/overlay";
import { notify } from "@/components/ui/toast";
import { useCan } from "@/components/admin/permissions";

/** How long the Excel buttons of a sent report keep working (lib/reports/run.ts). */
const DOWNLOAD_DAYS = 90;

type Preset = "current" | "last";
type Choice = Preset | "custom";

/** The saved report as it would be emailed now, with a test send and a send to the whole list. */
export function ReportSend({
  id,
  recipients,
  yourEmail,
  periods,
  today,
  canSend,
  canSendAll,
}: {
  id: string;
  recipients: string[];
  yourEmail: string;
  periods: Record<Preset, string>;
  /** Today in Costa Rica, "2026-12-14": the last day that can be chosen. */
  today: string;
  canSend: boolean;
  /** Sending to the whole list needs the Edit permission; a test to yourself does not. */
  canSendAll: boolean;
}) {
  const [choice, setChoice] = useState<Choice>("current");
  const [range, setRange] = useState<DayRange | null>(null);
  const [testing, startTest] = useTransition();
  // Bumped after a send so the frame reloads with fresh numbers.
  const [version, setVersion] = useState(0);
  // Chosen dates with no dates yet: nothing to preview or send until both days are picked.
  const waiting = choice === "custom" && !range;
  const query = choice === "custom" ? (range ? `period=custom&from=${range.from}&to=${range.to}` : null) : `period=${choice}`;
  const src = query ? `/api/admin/reports/${id}/preview?${query}&v=${version}` : null;
  const covers = choice === "custom" ? (range ? (range.from === range.to ? formatDayString(range.from) : `${formatDayString(range.from)} to ${formatDayString(range.to)}`) : "") : periods[choice];

  const send = async (test: boolean) => {
    if (choice === "custom" && !range) return;
    const r = await sendReport(id, choice === "custom" ? range! : choice, test);
    if (!r.ok) return void notify.error("Not sent", { description: r.error });
    notify.success(test ? "Test sent" : "Report sent", { description: test ? `Check ${yourEmail}.` : `Sent to ${recipients.length === 1 ? recipients[0] : `${recipients.length} addresses`}.` });
    setVersion((v) => v + 1);
  };

  return (
    <div className="space-y-4">
      <div>
        <div>
          <label htmlFor="report-period" className="mb-2 block font-ui text-[15px] font-semibold text-ink">
            Period
          </label>
          <NativeSelect id="report-period" value={choice} onChange={(e) => setChoice(e.target.value as Choice)}>
            <option value="current">This period so far ({periods.current})</option>
            <option value="last">Last full period ({periods.last})</option>
            <option value="custom">Dates I choose</option>
          </NativeSelect>
        </div>
        {choice === "custom" ? (
          <div className="mt-4">
            <label htmlFor="report-dates" className="mb-2 block font-ui text-[15px] font-semibold text-ink">
              First and last day
            </label>
            <DateRangePicker id="report-dates" value={range} onChange={setRange} max={today} />
            <p className="mt-2 text-[15px] text-muted">A day in a report closes at 6 pm Costa Rica time, the same as in the automatic reports.</p>
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="secondary" loading={testing} disabled={!canSend || waiting} onClick={() => startTest(() => send(true))}>
          <FlaskConical aria-hidden /> Send me a test
        </Button>
        {canSendAll ? (
          <Confirm
            trigger={
              <Button type="button" disabled={!canSend || waiting}>
                <Send aria-hidden /> Send now
              </Button>
            }
            title={`Send this report to ${recipients.length === 1 ? recipients[0] : `${recipients.length} addresses`}?`}
            body={`It covers ${covers} and goes to: ${recipients.join(", ")}. The automatic sends stay on their usual days.`}
            confirmLabel="Send now"
            onConfirm={() => send(false)}
          />
        ) : null}
      </div>
      {src ? (
        <>
          <iframe key={src} src={src} title="Report preview" sandbox="" className="h-[720px] w-full rounded-md border border-line bg-sunken" />
          <div>
            <p className="font-ui text-[15px] font-semibold text-ink">Download for this period</p>
            <ul className="mt-2 space-y-2">
              {[
                { href: `/api/admin/reports/${id}/export?${query}&list=graduates`, label: "Excel: agents who completed everything" },
                { href: `/api/admin/reports/${id}/export?${query}&list=completions`, label: "Excel: everyone who completed something in this period" },
                { href: `${src}&download=1`, label: "This report as an HTML file" },
              ].map((d) => (
                <li key={d.label}>
                  <a href={d.href} className="inline-flex items-center gap-2 font-ui text-[15px] font-semibold text-link hover:text-link-hover">
                    <Download aria-hidden className="size-5 shrink-0 stroke-[1.75]" /> {d.label}
                  </a>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[15px] text-muted">The email has the same two Excel buttons, one under each list. They work for {DOWNLOAD_DAYS} days without signing in.</p>
          </div>
        </>
      ) : (
        <p className="rounded-md bg-sunken px-5 py-8 text-center text-[16px] text-muted">Choose the first and the last day to see the report for those dates.</p>
      )}
    </div>
  );
}

/** The on/off switch in the reports list. */
export function ReportToggle({ id, enabled, name }: { id: string; enabled: boolean; name: string }) {
  const [on, setOn] = useState(enabled);
  const [pending, start] = useTransition();
  const canEdit = useCan("update");
  return (
    <Switch
      checked={on}
      disabled={pending || !canEdit}
      aria-label={`Send “${name}” automatically`}
      onCheckedChange={(next) =>
        start(async () => {
          setOn(next);
          const r = await setReportEnabled(id, next);
          if (!r.ok) {
            setOn(!next);
            return void notify.error("Not changed", { description: r.error });
          }
          notify.success(next ? "Report turned on" : "Report paused");
        })
      }
    />
  );
}

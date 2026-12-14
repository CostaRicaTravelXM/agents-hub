"use client";

import { useState, useTransition } from "react";
import { Download, FlaskConical, Send } from "lucide-react";
import { sendReport, setReportEnabled } from "@/app/actions/reports";
import { Button } from "@/components/ui/button";
import { NativeSelect, Switch } from "@/components/ui/form";
import { Confirm } from "@/components/ui/overlay";
import { notify } from "@/components/ui/toast";
import { useCan } from "@/components/admin/permissions";

type Choice = "current" | "last";

/** The saved report as it would be emailed now, with a test send and a send to the whole list. */
export function ReportSend({
  id,
  recipients,
  yourEmail,
  periods,
  canSend,
  canSendAll,
}: {
  id: string;
  recipients: string[];
  yourEmail: string;
  periods: Record<Choice, string>;
  canSend: boolean;
  /** Sending to the whole list needs the Edit permission; a test to yourself does not. */
  canSendAll: boolean;
}) {
  const [choice, setChoice] = useState<Choice>("current");
  const [testing, startTest] = useTransition();
  // Bumped after a send so the frame reloads with fresh numbers.
  const [version, setVersion] = useState(0);
  const src = `/api/admin/reports/${id}/preview?period=${choice}&v=${version}`;

  const send = async (test: boolean) => {
    const r = await sendReport(id, choice, test);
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
          </NativeSelect>
        </div>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="secondary" loading={testing} disabled={!canSend} onClick={() => startTest(() => send(true))}>
          <FlaskConical aria-hidden /> Send me a test
        </Button>
        {canSendAll ? (
          <Confirm
            trigger={
              <Button type="button" disabled={!canSend}>
                <Send aria-hidden /> Send now
              </Button>
            }
            title={`Send this report to ${recipients.length === 1 ? recipients[0] : `${recipients.length} addresses`}?`}
            body={`It covers ${periods[choice]} and goes to: ${recipients.join(", ")}. The automatic sends stay on their usual days.`}
            confirmLabel="Send now"
            onConfirm={() => send(false)}
          />
        ) : null}
      </div>
      <iframe key={src} src={src} title="Report preview" sandbox="" className="h-[720px] w-full rounded-md border border-line bg-sunken" />
      <a href={`${src}&download=1`} className="inline-flex items-center gap-2 font-ui text-[15px] font-semibold text-link hover:text-link-hover">
        <Download aria-hidden className="size-5 stroke-[1.75]" /> Download this report as an HTML file
      </a>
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

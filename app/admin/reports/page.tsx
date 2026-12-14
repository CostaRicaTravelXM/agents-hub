import type { Metadata } from "next";
import Link from "next/link";
import { MailCheck, Plus } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { Can } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { mailConfigured } from "@/lib/mail";
import { AdminHeader, Table, Td, Th } from "@/components/admin/ui";
import { MailNotice } from "@/components/admin/report-notice";
import { ReportToggle } from "@/components/admin/report-send";
import { Button } from "@/components/ui/button";
import { EmptyState, StatusDot } from "@/components/ui/surface";
import { cadenceOf } from "@/lib/reports/run";
import { cadenceLabel, formatClose, formatDay, nextClose, periodLabel } from "@/lib/reports/schedule";

export const metadata: Metadata = { title: "Reports" };

const TRIGGER = { schedule: "Automatic", manual: "Sent by hand", test: "Test" } as const;
const RUN_TONE = { sent: "success", failed: "danger", sending: "warning" } as const;
const RUN_LABEL = { sent: "Sent", failed: "Failed", sending: "Sending" } as const;

/** Email reports for people outside the Hub: what each one covers, who gets it and when it last went out. */
export default async function ReportsPage() {
  await requirePermission("reports");
  const supabase = await createClient();
  const [{ data: schedules }, { data: runs }, { data: categories }] = await Promise.all([
    supabase.from("hub_report_schedules").select("*").order("created_at"),
    supabase.from("hub_report_runs").select("*").order("created_at", { ascending: false }).limit(25),
    supabase.from("categories").select("id, name"),
  ]);
  const now = new Date();
  const names = new Map((schedules ?? []).map((s) => [s.id, s.name]));
  const scopes = new Map((categories ?? []).map((c) => [c.id, c.name]));

  return (
    <>
      <AdminHeader
        title="Reports"
        description="Emails the Hub sends on its own: who completed which courses, and who has completed them all. Each report has its own schedule and its own list of people."
        actions={
          <Can action="create">
            <Button asChild>
              <Link href="/admin/reports/new">
                <Plus aria-hidden /> New report
              </Link>
            </Button>
          </Can>
        }
      />
      {mailConfigured() ? null : <MailNotice />}

      {schedules?.length ? (
        <Table>
          <thead>
            <tr>
              <Th>Report</Th>
              <Th>Goes out</Th>
              <Th>Sent to</Th>
              <Th>Next</Th>
              <Th>Automatic</Th>
            </tr>
          </thead>
          <tbody>
            {schedules.map((s) => (
              <tr key={s.id} className="transition-colors duration-120 hover:bg-page">
                <Td>
                  <Link href={`/admin/reports/${s.id}`} className="font-semibold text-ink hover:text-link">
                    {s.name}
                  </Link>
                  <p className="text-[13px] text-muted">{s.category_id ? (scopes.get(s.category_id) ?? "All courses") : "All courses"}</p>
                </Td>
                <Td>
                  {cadenceLabel(cadenceOf(s))}
                  <p className="text-[13px] text-muted">6 pm Costa Rica time</p>
                </Td>
                <Td className="max-w-[260px]">
                  <span className="break-all">{s.recipients[0]}</span>
                  {s.recipients.length > 1 ? <p className="text-[13px] text-muted">and {s.recipients.length - 1} more</p> : null}
                </Td>
                <Td className="whitespace-nowrap">{s.enabled ? formatClose(nextClose(cadenceOf(s), now)) : <span className="text-muted">Paused</span>}</Td>
                <Td>
                  <ReportToggle id={s.id} enabled={s.enabled} name={s.name} />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : (
        <EmptyState
          icon={<MailCheck aria-hidden />}
          title="No reports yet"
          body="Create one to email someone the agents who completed courses, every week, twice a month or every month."
          action={
            <Button asChild>
              <Link href="/admin/reports/new">
                <Plus aria-hidden /> New report
              </Link>
            </Button>
          }
        />
      )}

      {runs?.length ? (
        <section aria-labelledby="report-history" className="mt-10">
          <h2 id="report-history" className="mb-4 font-ui text-[20px] font-semibold text-ink">
            Sent recently
          </h2>
          <Table>
            <thead>
              <tr>
                <Th>When</Th>
                <Th>Report</Th>
                <Th>Period</Th>
                <Th>Sent to</Th>
                <Th>Result</Th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => {
                const stats = r.stats as { completions?: number; newGraduates?: number } | null;
                return (
                  <tr key={r.id}>
                    <Td className="whitespace-nowrap">
                      {formatDay(r.created_at)}
                      <p className="text-[13px] text-muted">{TRIGGER[r.trigger as keyof typeof TRIGGER]}</p>
                    </Td>
                    <Td>
                      <Link href={`/admin/reports/${r.schedule_id}`} className="font-semibold text-ink hover:text-link">
                        {names.get(r.schedule_id) ?? "Report"}
                      </Link>
                    </Td>
                    <Td className="whitespace-nowrap">
                      {periodLabel({ start: new Date(r.period_start), end: new Date(r.period_end) })}
                      {typeof stats?.completions === "number" ? (
                        <p className="text-[13px] text-muted">
                          {stats.completions} {stats.completions === 1 ? "completion" : "completions"}, {stats.newGraduates ?? 0} completed everything
                        </p>
                      ) : null}
                    </Td>
                    <Td className="max-w-[240px]">
                      <span className="break-all">{r.recipients[0]}</span>
                      {r.recipients.length > 1 ? <p className="text-[13px] text-muted">and {r.recipients.length - 1} more</p> : null}
                    </Td>
                    <Td>
                      <span className="inline-flex items-center gap-2 whitespace-nowrap">
                        <StatusDot tone={RUN_TONE[r.status as keyof typeof RUN_TONE]} /> {RUN_LABEL[r.status as keyof typeof RUN_LABEL]}
                      </span>
                      {r.status === "failed" && r.error ? <p className="max-w-[260px] text-[13px] text-danger">{r.error}</p> : null}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </section>
      ) : null}
    </>
  );
}

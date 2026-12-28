import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { can, requirePermission } from "@/lib/auth";
import { deleteReport } from "@/app/actions/reports";
import { MoreMenu } from "@/components/admin/editor";
import { ViewOnly } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { mailConfigured } from "@/lib/mail";
import { AdminHeader, Panel } from "@/components/admin/ui";
import { MailNotice } from "@/components/admin/report-notice";
import { ReportForm } from "@/components/admin/report-form";
import { ReportSend } from "@/components/admin/report-send";
import { StatusDot } from "@/components/ui/surface";
import { cadenceOf } from "@/lib/reports/run";
import { cadenceLabel, choosePeriod, formatClose, nextClose, periodLabel, reportToday } from "@/lib/reports/schedule";

export const metadata: Metadata = { title: "Edit report" };

export default async function EditReportPage({ params }: PageProps<"/admin/reports/[id]">) {
  const viewer = await requirePermission("reports");
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: item }, { data: categories }] = await Promise.all([
    supabase.from("hub_report_schedules").select("*").eq("id", id).maybeSingle(),
    supabase.from("categories").select("id, name").order("sort_order").order("name"),
  ]);
  if (!item) notFound();
  const now = new Date();
  const cadence = cadenceOf(item);
  const canSend = mailConfigured();

  return (
    <>
      <AdminHeader
        back={{ href: "/admin/reports", label: "Reports" }}
        title={item.name}
        description={
          <span className="inline-flex items-center gap-2">
            <StatusDot tone={item.enabled ? "success" : "muted"} />
            {item.enabled ? `${cadenceLabel(cadence)}. Next: ${formatClose(nextClose(cadence, now))}, 6 pm Costa Rica time` : "Paused"}
          </span>
        }
        actions={
          <MoreMenu
            remove={{
              run: deleteReport.bind(null, item.id),
              label: "Delete this report",
              title: `Delete “${item.name}”?`,
              body: "It stops being sent and its history is removed. This cannot be undone.",
              after: "/admin/reports",
            }}
          />
        }
      />
      {canSend ? null : <MailNotice />}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="rounded-lg bg-card p-5 shadow-card md:p-8">
          <ViewOnly>
            <ReportForm key={item.updated_at} item={item} categories={categories ?? []} />
          </ViewOnly>
        </div>
        <Panel title="Preview and send" description="How it looks with today’s numbers, once your changes are saved.">
          <ReportSend
            key={item.updated_at}
            id={item.id}
            recipients={item.recipients}
            yourEmail={viewer.email}
            canSend={canSend}
            canSendAll={can(viewer, "reports", "update")}
            everythingNext={item.everything_next}
            today={reportToday(now)}
            periods={{ current: periodLabel(choosePeriod(cadence, "current", now)), last: periodLabel(choosePeriod(cadence, "last", now)), all: periodLabel(choosePeriod(cadence, "all", now)) }}
          />
        </Panel>
      </div>
    </>
  );
}

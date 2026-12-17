import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import { mailConfigured, sendMail } from "@/lib/mail";
import type { Json, Tables } from "@/lib/database.types";
import { buildReport, type CompletionRow, type NewAgentRow, type ReportData, type Section } from "@/lib/reports/build";
import type { Downloads } from "@/lib/reports/excel";
import { renderReportHtml, renderReportText, reportSubject } from "@/lib/reports/render";
import { lastClose, periodEndingAt, type Cadence, type Period } from "@/lib/reports/schedule";

export type Schedule = Tables<"hub_report_schedules">;
type Service = ReturnType<typeof createServiceClient>;

export const cadenceOf = (s: Pick<Schedule, "frequency" | "weekday">): Cadence => ({ frequency: s.frequency as Cadence["frequency"], weekday: s.weekday });

const PAGE = 1000;

/** Reads the courses the report covers and every agent completion of them. Staff accounts are left out. */
export async function loadReport(schedule: Schedule, period: Period, supabase: Service = createServiceClient()): Promise<ReportData> {
  let scope = "All courses";
  let unit = "courses";
  if (schedule.category_id) {
    const { data: category } = await supabase.from("categories").select("name, slug").eq("id", schedule.category_id).maybeSingle();
    if (category) {
      scope = category.name;
      if (category.slug === "masterclasses") unit = "masterclasses";
    }
  }

  let courseQuery = supabase.from("courses").select("id, title").eq("status", "published").order("sort_order").order("title");
  if (schedule.category_id) courseQuery = courseQuery.eq("category_id", schedule.category_id);
  const { data: courses, error: coursesError } = await courseQuery;
  if (coursesError) throw new Error(coursesError.message);

  const completions: CompletionRow[] = [];
  const ids = (courses ?? []).map((c) => c.id);
  for (let from = 0; ids.length; from += PAGE) {
    const { data, error } = await supabase
      .from("enrollments")
      .select("id, course_id, completed_at, profile:profiles!inner(id, full_name, email, company, country, role)")
      .in("course_id", ids)
      .not("completed_at", "is", null)
      .lte("completed_at", period.end.toISOString())
      .eq("profile.role", "agent")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const e of data ?? []) {
      completions.push({
        agent: { id: e.profile.id, name: e.profile.full_name, email: e.profile.email, company: e.profile.company, country: e.profile.country },
        courseId: e.course_id,
        completedAt: e.completed_at!,
      });
    }
    if ((data ?? []).length < PAGE) break;
  }

  const newAgents: NewAgentRow[] = [];
  if ((schedule.sections as Section[]).includes("new_agents")) {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, full_name, email, company, country, created_at")
      .eq("role", "agent")
      .gt("created_at", period.start.toISOString())
      .lte("created_at", period.end.toISOString())
      .order("created_at", { ascending: false })
      .limit(PAGE);
    if (error) throw new Error(error.message);
    for (const p of data ?? []) newAgents.push({ id: p.id, name: p.full_name, email: p.email, company: p.company, country: p.country, createdAt: p.created_at });
  }

  return buildReport({ period, scope, unit, courses: courses ?? [], completions, newAgents });
}

/** The report as it would be emailed: subject, HTML and plain text. */
export async function composeReport(schedule: Schedule, period: Period, opts: { test?: boolean; downloads?: Downloads } = {}, supabase?: Service) {
  const data = await loadReport(schedule, period, supabase);
  const options = { name: schedule.name, note: schedule.note, sections: schedule.sections as Section[], appUrl: env.appUrl.replace(/\/$/, ""), test: opts.test, downloads: opts.downloads };
  return { data, subject: reportSubject(data, options), html: renderReportHtml(data, options), text: renderReportText(data, options) };
}

/** How long the Excel buttons of a sent report keep working. */
export const DOWNLOAD_DAYS = 90;
export const hashDownloadToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * The Excel links for one send. Whoever receives the report may have no Hub account, so
 * the link carries a random token made for this send; only its hash is stored. Undefined
 * when it could not be stored: the report then goes out without the buttons.
 */
async function downloadLinks(supabase: Service, runId: string): Promise<Downloads | undefined> {
  const token = randomBytes(32).toString("base64url");
  const { error } = await supabase.from("hub_report_runs").update({ download_token_hash: hashDownloadToken(token) }).eq("id", runId);
  if (error) {
    console.error("report download links", runId, error.message);
    return undefined;
  }
  const base = `${env.appUrl.replace(/\/$/, "")}/api/reports/download/${token}`;
  return { graduates: `${base}?list=graduates`, completions: `${base}?list=completions` };
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

/** Composes, emails and records the outcome on a run row that already exists. */
async function deliver(supabase: Service, runId: string, schedule: Schedule, period: Period, to: string[], test: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const downloads = await downloadLinks(supabase, runId);
    const report = await composeReport(schedule, period, { test, downloads }, supabase);
    await supabase.from("hub_report_runs").update({ subject: report.subject, stats: { ...report.data.totals, courses: report.data.courseCount } as Json }).eq("id", runId);
    await sendMail({ to, subject: report.subject, html: report.html, text: report.text });
    await supabase.from("hub_report_runs").update({ status: "sent", error: null, finished_at: new Date().toISOString() }).eq("id", runId);
    return { ok: true };
  } catch (e) {
    const error = errorText(e);
    console.error("report send", schedule.id, error);
    await supabase.from("hub_report_runs").update({ status: "failed", error, finished_at: new Date().toISOString() }).eq("id", runId);
    return { ok: false, error };
  }
}

/** An admin pressed "Send now" (everyone on the list) or "Send me a test" (only them). */
export async function sendReportManually(schedule: Schedule, period: Period, opts: { test: boolean; to: string[]; sentBy: string }) {
  const supabase = createServiceClient();
  const { data: run, error } = await supabase
    .from("hub_report_runs")
    .insert({
      schedule_id: schedule.id,
      trigger: opts.test ? "test" : "manual",
      period_start: period.start.toISOString(),
      period_end: period.end.toISOString(),
      recipients: opts.to,
      sent_by: opts.sentBy,
    })
    .select("id")
    .single();
  if (error) return { ok: false as const, error: error.message };
  return deliver(supabase, run.id, schedule, period, opts.to, opts.test);
}

/** A scheduled send is retried by later job runs up to this many times. */
const MAX_ATTEMPTS = 3;
/** A close older than this is not sent any more (the job was off for days, or the report was switched back on). */
const STALE_MS = 3 * 24 * 3600_000;
/** A run stuck in "sending" this long is taken to have crashed. */
const STUCK_MS = 15 * 60_000;

export type DueResult = { schedule: string; outcome: "sent" | "failed" | "not_due" | "already_sent" | "in_progress" | "gave_up"; error?: string };

/**
 * The daily job: sends every enabled report whose period has closed and has not
 * gone out yet. Safe to call as often as you like. The run row is written first and
 * is unique per report and period, so two jobs can never both email the same report.
 */
export async function sendDueReports(now = new Date()): Promise<{ configured: boolean; results: DueResult[] }> {
  if (!mailConfigured()) return { configured: false, results: [] };
  const supabase = createServiceClient();
  const { data: schedules, error } = await supabase.from("hub_report_schedules").select("*").eq("enabled", true);
  if (error) throw new Error(error.message);

  const results: DueResult[] = [];
  for (const schedule of schedules ?? []) {
    const close = lastClose(cadenceOf(schedule), now);
    // Created after this close: its first report is the next one.
    if (close.getTime() < new Date(schedule.created_at).getTime() || now.getTime() - close.getTime() > STALE_MS) {
      results.push({ schedule: schedule.name, outcome: "not_due" });
      continue;
    }
    const period = periodEndingAt(cadenceOf(schedule), close);
    const claim = await supabase
      .from("hub_report_runs")
      .insert({ schedule_id: schedule.id, trigger: "schedule", period_start: period.start.toISOString(), period_end: period.end.toISOString(), recipients: schedule.recipients })
      .select("id")
      .single();
    let runId = claim.data?.id ?? null;

    if (!runId) {
      if (claim.error?.code !== "23505") {
        results.push({ schedule: schedule.name, outcome: "failed", error: claim.error?.message });
        continue;
      }
      // Already claimed for this period: only pick it up again if it failed or crashed.
      const { data: existing } = await supabase
        .from("hub_report_runs")
        .select("id, status, attempts, created_at")
        .eq("schedule_id", schedule.id)
        .eq("trigger", "schedule")
        .eq("period_end", period.end.toISOString())
        .single();
      if (!existing || existing.status === "sent") {
        results.push({ schedule: schedule.name, outcome: "already_sent" });
        continue;
      }
      const stuck = existing.status === "sending" && now.getTime() - new Date(existing.created_at).getTime() > STUCK_MS;
      if (existing.status === "sending" && !stuck) {
        results.push({ schedule: schedule.name, outcome: "in_progress" });
        continue;
      }
      if (existing.attempts >= MAX_ATTEMPTS) {
        results.push({ schedule: schedule.name, outcome: "gave_up" });
        continue;
      }
      // Only one job wins this update: it matches the exact attempt count it read.
      const { data: retaken } = await supabase
        .from("hub_report_runs")
        .update({ status: "sending", attempts: existing.attempts + 1, recipients: schedule.recipients, created_at: now.toISOString() })
        .eq("id", existing.id)
        .eq("attempts", existing.attempts)
        .eq("status", existing.status)
        .select("id");
      if (!retaken?.length) {
        results.push({ schedule: schedule.name, outcome: "in_progress" });
        continue;
      }
      runId = existing.id;
    }

    const sent = await deliver(supabase, runId, schedule, period, schedule.recipients, false);
    results.push(sent.ok ? { schedule: schedule.name, outcome: "sent" } : { schedule: schedule.name, outcome: "failed", error: sent.error });
  }
  return { configured: true, results };
}

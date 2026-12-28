import { NextResponse, type NextRequest } from "next/server";
import { can, getViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { HOST_ANSWER_LABEL, SOLD_LABEL, isHostAnswer, isSoldAnswer } from "@/lib/hub/intake";

function csv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    // Neutralise spreadsheet formula injection and quote everything that needs it.
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join("\r\n");
}

/** The sign-up answers as CSV columns, in words. Empty for an advisor who was never asked. */
function intakeColumns(i: { books_through_host: string | null; host_agency: string | null; sold_costa_rica: string | null; has_client_now: boolean | null } | undefined) {
  return {
    books_through_host: isHostAnswer(i?.books_through_host) ? HOST_ANSWER_LABEL[i.books_through_host] : "",
    host_agency_at_signup: i?.host_agency ?? "",
    sold_costa_rica_before: isSoldAnswer(i?.sold_costa_rica) ? SOLD_LABEL[i.sold_costa_rica] : "",
    has_client_now: i?.has_client_now == null ? "" : i.has_client_now ? "Yes" : "Not yet",
  };
}

const PAGE = 1000;

/** Every row, a page at a time: one read never answers more than 1,000. Throws when a page cannot be read, so half a list is never sent as the whole. */
async function everyRow<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await read(from, from + PAGE - 1);
    if (error || !data) throw new Error(error?.message ?? "no answer");
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

/** Staff CSV exports for reporting outside the Hub. */
export async function GET(request: NextRequest) {
  const viewer = await getViewer();
  if (!can(viewer, "overview", "read") && !can(viewer, "agents", "read")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const type = request.nextUrl.searchParams.get("type");
  try {
    return await download(type);
  } catch (e) {
    console.error("export", type, e);
    return new NextResponse("The download could not be made. Go back, wait a minute and try again.", { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
}

async function download(type: string | null) {
  const supabase = await createClient();

  let rows: Record<string, unknown>[] = [];
  let name = "export";
  if (type === "agents") {
    const [agents, intake] = await Promise.all([
      everyRow((from, to) => supabase.from("agent_summary").select("*").eq("role", "agent").eq("unconfirmed_signup", false).order("created_at").order("id").range(from, to)),
      everyRow((from, to) => supabase.from("hub_advisor_intake").select("user_id, books_through_host, host_agency, sold_costa_rica, has_client_now").order("user_id").range(from, to)),
    ]);
    const answers = new Map(intake.map((i) => [i.user_id, i]));
    rows = agents.map((a) => ({
      name: a.full_name,
      email: a.email,
      company: a.company,
      country: a.country,
      registered: a.created_at,
      last_activity: a.last_activity_at,
      enrollments: a.enrollments,
      completed_courses: a.completed_courses,
      certificates: a.certificates,
      learning_minutes: Math.round(Number(a.learning_seconds ?? 0) / 60),
      avg_progress_pct: a.avg_progress,
      ...intakeColumns(a.id ? answers.get(a.id) : undefined),
    }));
    name = "travelxm-academy-agents";
  } else if (type === "enrollments") {
    const enrollments = await everyRow((from, to) =>
      supabase
        .from("enrollments")
        .select("enrolled_at, completed_at, progress_pct, last_activity_at, profile:profiles!inner(full_name, email, company, role), course:courses(title)")
        .eq("profile.role", "agent")
        .order("id")
        .range(from, to),
    );
    rows = enrollments.map((e) => ({
      agent: e.profile.full_name,
      email: e.profile.email,
      company: e.profile.company,
      course: e.course?.title,
      enrolled: e.enrolled_at,
      progress_pct: e.progress_pct,
      completed: e.completed_at,
      last_activity: e.last_activity_at,
    }));
    name = "travelxm-academy-enrollments";
  } else {
    return NextResponse.json({ error: "Unknown export" }, { status: 400 });
  }

  return new NextResponse(`﻿${csv(rows)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

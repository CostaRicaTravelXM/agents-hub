import { NextResponse, type NextRequest } from "next/server";
import { can, getViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { cadenceOf, composeReport } from "@/lib/reports/run";
import { periodFromQuery } from "@/lib/reports/schedule";

/** Admins only. The report exactly as it would be emailed now, for the preview frame in Admin → Reports. */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/admin/reports/[id]/preview">) {
  const viewer = await getViewer();
  if (!can(viewer, "reports", "read")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const { id } = await ctx.params;
  const supabase = await createClient();
  const { data: schedule } = await supabase.from("hub_report_schedules").select("*").eq("id", id).maybeSingle();
  if (!schedule) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const query = request.nextUrl.searchParams;
  const period = periodFromQuery(cadenceOf(schedule), query, new Date());
  if (!period) return NextResponse.json({ error: "Choose a first and a last day, no later than today." }, { status: 400 });
  // In the preview the Excel buttons point at the signed-in download for the same period.
  const pick = new URLSearchParams();
  for (const key of ["period", "from", "to"]) if (query.get(key)) pick.set(key, query.get(key)!);
  const excel = (list: string) => `${request.nextUrl.origin}/api/admin/reports/${id}/export?${pick}${pick.size ? "&" : ""}list=${list}`;
  const report = await composeReport(schedule, period, { downloads: { graduates: excel("graduates"), completions: excel("completions") } });
  const download = request.nextUrl.searchParams.get("download") === "1";
  return new NextResponse(report.html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      // The report holds no scripts; this keeps it that way even if a name ever carried markup.
      "Content-Security-Policy": "default-src 'none'; img-src https:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'self'",
      ...(download ? { "Content-Disposition": `attachment; filename="travelxm-report-${new Date().toISOString().slice(0, 10)}.html"` } : {}),
    },
  });
}

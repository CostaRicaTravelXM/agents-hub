import { NextResponse, type NextRequest } from "next/server";
import { can, getViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { cadenceOf, loadReport, reportFile } from "@/lib/reports/run";
import { periodFromQuery } from "@/lib/reports/schedule";

/**
 * Whoever may see Reports. The Excel file the email carries, for the period chosen in Admin → Reports.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/admin/reports/[id]/export">) {
  const viewer = await getViewer();
  if (!can(viewer, "reports", "read")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const { id } = await ctx.params;
  const query = request.nextUrl.searchParams;

  const supabase = await createClient();
  const { data: schedule } = await supabase.from("hub_report_schedules").select("*").eq("id", id).maybeSingle();
  if (!schedule) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const period = periodFromQuery(cadenceOf(schedule), query, new Date());
  if (!period) return NextResponse.json({ error: "Choose a first and a last day, no later than today." }, { status: 400 });

  const file = await reportFile(await loadReport(schedule, period));
  return new NextResponse(new Uint8Array(file.content), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": `attachment; filename="${file.filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

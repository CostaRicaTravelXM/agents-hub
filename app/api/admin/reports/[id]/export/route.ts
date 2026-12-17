import { NextResponse, type NextRequest } from "next/server";
import { can, getViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isList, reportFileName, reportXlsx } from "@/lib/reports/excel";
import { cadenceOf, loadReport } from "@/lib/reports/run";
import { periodFromQuery } from "@/lib/reports/schedule";
import { XLSX_MIME } from "@/lib/reports/xlsx";

/**
 * Admins only. One list of a report as an Excel file, for the period chosen in Admin → Reports:
 * ?list=graduates (completed everything) or ?list=completions (finished something in the period).
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/admin/reports/[id]/export">) {
  const viewer = await getViewer();
  if (!can(viewer, "reports", "read")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const { id } = await ctx.params;
  const query = request.nextUrl.searchParams;
  const list = query.get("list");
  if (!isList(list)) return NextResponse.json({ error: "Unknown list" }, { status: 400 });

  const supabase = await createClient();
  const { data: schedule } = await supabase.from("hub_report_schedules").select("*").eq("id", id).maybeSingle();
  if (!schedule) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const period = periodFromQuery(cadenceOf(schedule), query, new Date());
  if (!period) return NextResponse.json({ error: "Choose a first and a last day, no later than today." }, { status: 400 });

  const data = await loadReport(schedule, period);
  return new NextResponse(Buffer.from(reportXlsx(data, list)), {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="${reportFileName(data, list)}"`,
      "Cache-Control": "no-store",
    },
  });
}

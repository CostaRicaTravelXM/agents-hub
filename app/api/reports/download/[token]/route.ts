import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { isList, reportFileName, reportXlsx } from "@/lib/reports/excel";
import { DOWNLOAD_DAYS, hashDownloadToken, loadReport } from "@/lib/reports/run";
import { XLSX_MIME } from "@/lib/reports/xlsx";

export const dynamic = "force-dynamic";

const gone = (status: number) =>
  new NextResponse("This download link no longer works. Ask whoever sends the report for a new one, or open Admin, Reports in the Agents Hub.", {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });

/**
 * The Excel buttons in the report emails sent before the file itself was attached; new emails
 * have none. No sign-in: the people who receive a report often
 * have no Hub account, so the long random token in the address is the key. It belongs to
 * one send, gives that send's two lists and nothing else, and stops working after
 * DOWNLOAD_DAYS or when the report is deleted.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/reports/download/[token]">) {
  const { token } = await ctx.params;
  const list = request.nextUrl.searchParams.get("list");
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !isList(list)) return gone(404);

  const supabase = createServiceClient();
  const { data: run } = await supabase
    .from("hub_report_runs")
    .select("period_start, period_end, created_at, schedule:hub_report_schedules(*)")
    .eq("download_token_hash", hashDownloadToken(token))
    .maybeSingle();
  if (!run?.schedule) return gone(404);
  if (Date.now() - new Date(run.created_at).getTime() > DOWNLOAD_DAYS * 86400_000) return gone(410);

  try {
    const data = await loadReport(run.schedule, { start: new Date(run.period_start), end: new Date(run.period_end) }, supabase);
    return new NextResponse(Buffer.from(reportXlsx(data, list)), {
      headers: {
        "Content-Type": XLSX_MIME,
        "Content-Disposition": `attachment; filename="${reportFileName(data, list)}"`,
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch (e) {
    console.error("report download", e instanceof Error ? e.message : e);
    return new NextResponse("The file could not be made just now. Please try again in a minute.", { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}

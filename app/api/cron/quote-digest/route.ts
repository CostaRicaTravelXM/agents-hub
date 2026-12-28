import { NextResponse, type NextRequest } from "next/server";
import { cronRefused } from "@/lib/cron";
import { runDailyDigest } from "@/lib/hub/quote-desk-run";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * The quotes desk's morning email: one summary to the shared mailboxes in
 * QUOTE_STAFF_EMAILS on working days, from 8:00 am Costa Rica time (the hour
 * and an off switch are in Admin → Quotes → Daily email). Vercel Cron calls
 * this every 15 minutes with `Authorization: Bearer CRON_SECRET` (vercel.json);
 * almost every call finds nothing to do. Called late, it still sends today's;
 * called twice, it sends once (lib/hub/quote-desk-run.ts).
 */
export async function GET(request: NextRequest) {
  const refused = cronRefused(request);
  if (refused) return refused;

  try {
    return NextResponse.json(await runDailyDigest());
  } catch (e) {
    console.error("cron quote-digest", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "The quotes summary job failed" }, { status: 500 });
  }
}

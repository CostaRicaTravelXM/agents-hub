import { NextResponse, type NextRequest } from "next/server";
import { cronRefused } from "@/lib/cron";
import { releaseDueQuotes } from "@/lib/hub/quote-hold";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Lets out what the team sent on a request once its few minutes to undo are
 * over, and what was planned for this moment. Vercel Cron calls it every minute
 * with `Authorization: Bearer CRON_SECRET` (vercel.json).
 */
export async function GET(request: NextRequest) {
  const refused = cronRefused(request);
  if (refused) return refused;

  try {
    return NextResponse.json({ released: await releaseDueQuotes() });
  } catch (e) {
    console.error("cron quote-hold", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "The quotes send job failed" }, { status: 500 });
  }
}

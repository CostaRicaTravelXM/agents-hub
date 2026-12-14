import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { sendDueReports } from "@/lib/reports/run";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Sends the scheduled reports (Admin → Reports) whose period has closed.
 * Vercel Cron calls this every hour with `Authorization: Bearer CRON_SECRET`
 * (vercel.json). Reports close at 6 pm Costa Rica time; the later calls of the day
 * find them already sent and do nothing, or retry one that failed.
 */
export async function GET(request: NextRequest) {
  const secret = env.cronSecret;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });

  try {
    const out = await sendDueReports();
    if (!out.configured) return NextResponse.json({ error: "Email is not set up (SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_SENDER_EMAIL)" }, { status: 503 });
    const failed = out.results.some((r) => r.outcome === "failed");
    return NextResponse.json(out, { status: failed ? 500 : 200 });
  } catch (e) {
    console.error("cron reports", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "The report job failed" }, { status: 500 });
  }
}

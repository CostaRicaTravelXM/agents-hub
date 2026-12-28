import { NextResponse, type NextRequest } from "next/server";
import { cronRefused } from "@/lib/cron";
import { env } from "@/lib/env";
import { flushOutbox } from "@/lib/hub/email-outbox";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Sends the emails still waiting in the queue: first the ones about quotes
 * (normally sent at once; these are retries), then one batch of announcements,
 * so a send to every advisor stays under the mailbox's daily limit
 * (HUB_ANNOUNCEMENT_BATCH per run, and none once HUB_DAILY_EMAIL_CAP emails
 * have left in the UTC day; quote and system emails are always sent). Vercel Cron calls it with
 * `Authorization: Bearer CRON_SECRET` (vercel.json).
 */
export async function GET(request: NextRequest) {
  const refused = cronRefused(request);
  if (refused) return refused;

  try {
    const quotes = await flushOutbox({ kind: "quote" });
    if (!quotes.configured) return NextResponse.json({ error: "Email is not set up (SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_SENDER_EMAIL)" }, { status: 503 });
    const system = await flushOutbox({ kind: "system" });
    const announcements = await flushOutbox({ kind: "announcement", limit: env.announcementBatch });
    return NextResponse.json({ quotes, system, announcements });
  } catch (e) {
    console.error("cron outbox", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "The email job failed" }, { status: 500 });
  }
}

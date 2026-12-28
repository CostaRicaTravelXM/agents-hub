import { NextResponse, type NextRequest } from "next/server";
import { cronRefused } from "@/lib/cron";
import { flushOutbox } from "@/lib/hub/email-outbox";
import { pullQuoteStages, syncPendingQuotes } from "@/lib/hub/quote-sync";
import { zohoConfigured } from "@/lib/zoho/client";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Keeps quote requests and Zoho CRM Bookings in step: sends what the Hub still
 * owes Zoho (a Booking not created, a stage, messages), then takes the stages
 * the team changed in Zoho. Vercel Cron calls it with `Authorization: Bearer
 * CRON_SECRET` (vercel.json). Does nothing while Zoho is not connected.
 */
export async function GET(request: NextRequest) {
  const refused = cronRefused(request);
  if (refused) return refused;

  try {
    if (!zohoConfigured()) return NextResponse.json({ zoho: false, pushed: 0, checked: 0, changed: 0 });
    const pushed = await syncPendingQuotes();
    const pulled = await pullQuoteStages();
    const mail = await flushOutbox({ kind: "quote" });
    return NextResponse.json({ zoho: true, pushed, ...pulled, emails: mail.sent });
  } catch (e) {
    console.error("cron quotes", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "The quotes job failed" }, { status: 500 });
  }
}

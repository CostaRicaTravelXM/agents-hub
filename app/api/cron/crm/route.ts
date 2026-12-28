import { NextResponse, type NextRequest } from "next/server";
import { cronRefused } from "@/lib/cron";
import { retryFailedCrmSends } from "@/lib/hub/crm-retry";
import { zohoConfigured } from "@/lib/zoho/client";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Retries what the Hub still owes Zoho CRM about advisors: a sign-up lead or a
 * completed profile whose send failed, or was never tried because Zoho was
 * down. A small batch each hour; a send that keeps failing waits longer each
 * time (lib/hub/crm-retry.ts). Vercel Cron calls it with `Authorization: Bearer
 * CRON_SECRET` (vercel.json). Does nothing while neither Zoho nor n8n is connected.
 */
export async function GET(request: NextRequest) {
  const refused = cronRefused(request);
  if (refused) return refused;

  try {
    const retried = await retryFailedCrmSends(10);
    return NextResponse.json({ zoho: zohoConfigured(), ...retried });
  } catch (e) {
    console.error("cron crm", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "The CRM retry job failed" }, { status: 500 });
  }
}

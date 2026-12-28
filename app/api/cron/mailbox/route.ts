import { NextResponse, type NextRequest } from "next/server";
import { cronRefused } from "@/lib/cron";
import { readMailbox } from "@/lib/hub/inbound";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Reads the emails that arrived in the reservations mailbox. Vercel Cron calls
 * it every two minutes with `Authorization: Bearer CRON_SECRET` (vercel.json).
 * Does nothing while the mailbox is not connected.
 */
export async function GET(request: NextRequest) {
  const refused = cronRefused(request);
  if (refused) return refused;
  const run = await readMailbox();
  return NextResponse.json(run, { status: run.error ? 500 : 200 });
}

import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { signedGetUrl } from "@/lib/storage";

/**
 * A quote sent as a PDF: open it (default) or download it. Row level security
 * decides who gets it: the advisor the quote is for, and the team. Everyone
 * else is sent away without learning whether the file exists.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/hub/quotes/proposals/[id]/file">) {
  const { id } = await ctx.params;
  const n = Number(id);
  const away = NextResponse.redirect(new URL("/quotes", request.url));
  if (!Number.isSafeInteger(n) || n <= 0) return away;
  const download = request.nextUrl.searchParams.get("mode") === "download";
  const supabase = await createClient();
  const { data: proposal } = await supabase.from("hub_quote_proposals").select("file_path, file_name, version").eq("id", n).maybeSingle();
  if (!proposal?.file_path) return away;
  const url = await signedGetUrl(proposal.file_path, { expiresIn: 300, inline: !download, downloadName: proposal.file_name ?? `TravelXM quote v${proposal.version}.pdf` });
  return NextResponse.redirect(url);
}

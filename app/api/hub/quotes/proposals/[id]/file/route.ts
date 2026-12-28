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
  // One option of a quote with options, when it has a PDF of its own (?option=). The same rule decides who may read it.
  const optionId = Number(request.nextUrl.searchParams.get("option") ?? "");
  const { data: option } = proposal && Number.isSafeInteger(optionId) && optionId > 0 ? await supabase.from("hub_quote_proposal_options").select("file_path, file_name, name").eq("id", optionId).eq("proposal_id", n).maybeSingle() : { data: null };
  const file = option?.file_path ? { path: option.file_path, name: option.file_name ?? `TravelXM quote ${option.name}.pdf` } : proposal?.file_path ? { path: proposal.file_path, name: proposal.file_name ?? `TravelXM quote v${proposal.version}.pdf` } : null;
  if (!file) return away;
  const url = await signedGetUrl(file.path, { expiresIn: 300, inline: !download, downloadName: file.name });
  return NextResponse.redirect(url);
}

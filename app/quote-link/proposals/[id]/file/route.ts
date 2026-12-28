import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { currentLink } from "@/lib/hub/quote-link";
import { signedGetUrl } from "@/lib/storage";

/**
 * The quote's PDF for a visitor holding a working link: only a file of the one
 * request that link is for. Anything else is sent back to the link page.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/quote-link/proposals/[id]/file">) {
  const { id } = await ctx.params;
  const n = Number(id);
  const away = NextResponse.redirect(new URL("/quote-link", request.url));
  const link = await currentLink();
  if (!link || link.state !== "ok" || !Number.isSafeInteger(n) || n <= 0) return away;
  const { data: proposal } = await createServiceClient().from("hub_quote_proposals").select("file_path, file_name, version, quote_id").eq("id", n).eq("quote_id", link.quoteId).maybeSingle();
  // One option of a quote with options, when it has a PDF of its own (?option=): only of a version of this same request.
  const optionId = Number(request.nextUrl.searchParams.get("option") ?? "");
  const { data: option } = proposal && Number.isSafeInteger(optionId) && optionId > 0 ? await createServiceClient().from("hub_quote_proposal_options").select("file_path, file_name, name").eq("id", optionId).eq("proposal_id", n).maybeSingle() : { data: null };
  const file = option?.file_path ? { path: option.file_path, name: option.file_name ?? `TravelXM quote ${option.name}.pdf` } : proposal?.file_path ? { path: proposal.file_path, name: proposal.file_name ?? `TravelXM quote v${proposal.version}.pdf` } : null;
  if (!file) return away;
  const url = await signedGetUrl(file.path, { expiresIn: 300, inline: true, downloadName: file.name });
  const res = NextResponse.redirect(url);
  res.headers.set("Referrer-Policy", "no-referrer");
  res.headers.set("Cache-Control", "no-store");
  return res;
}

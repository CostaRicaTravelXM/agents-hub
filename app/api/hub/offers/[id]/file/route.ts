import { NextResponse, type NextRequest } from "next/server";
import { can, getViewer } from "@/lib/auth";
import { offerIsCurrent } from "@/lib/hub/today";
import { createClient } from "@/lib/supabase/server";
import { fileExtension } from "@/lib/media";
import { signedGetUrl } from "@/lib/storage";

/**
 * Offer PDF or flyer: open inline (default) or download. Advisors get the file only
 * while the offer is on show (published, started and not ended, Costa Rica time);
 * RLS applies the same rule. Staff who may view Offers in Admin get it always.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/hub/offers/[id]/file">) {
  const { id } = await ctx.params;
  const download = request.nextUrl.searchParams.get("mode") === "download";
  const supabase = await createClient();
  const { data: offer } = await supabase.from("hub_offers").select("file_key, file_name, title, status, valid_from, valid_until").eq("id", id).maybeSingle();
  const onShow = offer ? offer.status === "published" && offerIsCurrent(offer) : false;
  if (!offer?.file_key || !(onShow || can(await getViewer(), "offers", "read"))) return NextResponse.redirect(new URL("/offers", request.url));
  const url = await signedGetUrl(offer.file_key, { expiresIn: 300, inline: !download, downloadName: offer.file_name ?? `${offer.title}.${fileExtension(offer.file_key) || "pdf"}` });
  return NextResponse.redirect(url);
}

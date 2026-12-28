import { NextResponse, type NextRequest } from "next/server";
import { permClient } from "@/lib/actions";
import { heldDocument } from "@/lib/hub/quote-held";
import { isUploadKey } from "@/lib/media";
import { signedGetUrl } from "@/lib/storage";

/**
 * The PDF of a quote that has not been sent yet, for the team only: the role is
 * checked here and again by row level security. `?option=` is one itinerary of a
 * quote with several, counted from 0. The path is read from the held action,
 * never from the address.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/admin/quotes/held/[id]/file">) {
  const id = Number((await ctx.params).id);
  const raw = request.nextUrl.searchParams.get("option");
  const option = raw === null ? null : Number(raw);
  try {
    const { supabase } = await permClient("quotes", "read");
    const { data: held } = Number.isSafeInteger(id) ? await supabase.from("hub_quote_held").select("args").eq("id", id).eq("state", "held").maybeSingle() : { data: null };
    const doc = held && (option === null || Number.isSafeInteger(option)) ? heldDocument(held, option) : null;
    if (doc?.file_path && isUploadKey("quote", doc.file_path)) return NextResponse.redirect(await signedGetUrl(doc.file_path, { expiresIn: 300, inline: true, downloadName: doc.file_name ?? "TravelXM quote.pdf" }));
  } catch {
    // Not allowed: sent away like a file that is not there.
  }
  return NextResponse.redirect(new URL("/admin/quotes", request.url));
}

import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { signedGetUrl } from "@/lib/storage";

/** A file that came with an email. Row level security decides who gets it; it is always downloaded, never opened in the Hub. */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/hub/quotes/files/[id]">) {
  const id = Number((await ctx.params).id);
  const away = NextResponse.redirect(new URL("/quotes", request.url));
  if (!Number.isSafeInteger(id) || id <= 0) return away;
  const { data: file } = await (await createClient()).from("hub_quote_files").select("path, name").eq("id", id).maybeSingle();
  return file ? NextResponse.redirect(await signedGetUrl(file.path, { expiresIn: 300, downloadName: file.name })) : away;
}

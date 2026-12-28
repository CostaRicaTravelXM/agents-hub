import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { allow, clientIp } from "@/lib/hub/limits";
import { linkCookie, readLinkToken } from "@/lib/hub/quote-link";
import { LINK_COOKIE, LINK_COOKIE_OLD } from "@/lib/hub/quote-link-token";

/**
 * The button in a quote email lands here. The token leaves the address bar at
 * once: it is moved into a cookie the page's scripts cannot read, and the
 * visitor is sent on to /quote-link, so it is never in a Referer header, a
 * bookmark or a screenshot of the page. Opening the same link again works.
 *
 * Nothing is changed by opening a link, so a mail scanner or a link preview
 * that fetches it does no harm.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/q/[token]">) {
  const { token } = await ctx.params;
  const to = (path: string) => {
    const res = NextResponse.redirect(new URL(path, request.url), 303);
    res.headers.set("Referrer-Policy", "no-referrer");
    res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    res.headers.set("Cache-Control", "no-store");
    return res;
  };
  // Tokens cannot be guessed (256 random bits); this only keeps a script from hammering the page.
  if (!(await allow("quote-link-open", await clientIp(), 40, 10 * 60))) return to("/quote-link?wait=1");

  const link = await readLinkToken(token, true);
  // Already signed in as the advisor this link is for: straight to the request, even with an old link.
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (link && data?.claims?.sub === link.userId) return to(`/quotes/${link.quoteId}`);

  if (!link || link.state !== "ok") {
    const res = to("/quote-link");
    res.cookies.delete({ name: LINK_COOKIE, path: "/quote-link" });
    // A link that was real once: remembered for an hour so "send me a new link" knows which request it was.
    if (link) res.cookies.set(LINK_COOKIE_OLD, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/quote-link", maxAge: 60 * 60 });
    else res.cookies.delete({ name: LINK_COOKIE_OLD, path: "/quote-link" });
    return res;
  }

  const res = to("/quote-link");
  res.cookies.set(LINK_COOKIE, token, linkCookie(link.expiresAt));
  res.cookies.delete({ name: LINK_COOKIE_OLD, path: "/quote-link" });
  return res;
}

import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { safeNext } from "@/lib/utils";

/** Paths that need a signed-in user. Role checks happen in the layouts. */
const PROTECTED = [
  "/dashboard",
  "/courses",
  "/learn",
  "/progress",
  "/resources",
  "/certificates",
  "/fam-trips",
  "/offers",
  "/quotes",
  "/notifications",
  "/books",
  "/read",
  "/marketing",
  "/tools",
  "/travel-essentials",
  "/faqs",
  "/profile",
  "/welcome",
  "/admin",
];
const AUTH_PAGES = ["/login", "/register", "/forgot-password"];

export async function proxy(request: NextRequest) {
  // For layouts, which cannot see the address: where to return after /welcome.
  // Always set here, so a value sent by a browser is never read.
  request.headers.set("x-hub-requested-path", request.nextUrl.pathname + request.nextUrl.search);
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      // Shared with the Agent Portal (".travelxm.com" in production).
      cookieOptions: { domain: process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN || undefined },
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // Refreshes the session cookie when needed. Do not put code between
  // createServerClient and getClaims().
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const { pathname, search } = request.nextUrl;

  if (!signedIn && PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return redirectWithCookies(url, response);
  }

  // The pages behind the button of a quote email: never indexed, never cached,
  // and no address is passed on to a site the visitor opens from them.
  if (pathname === "/quote-link" || pathname.startsWith("/quote-link/") || pathname.startsWith("/q/")) {
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    response.headers.set("Cache-Control", "no-store");
  }

  if (signedIn && AUTH_PAGES.includes(pathname)) {
    // `next` may carry a filter ("/courses?category=x"): it is an address, not only a path.
    return redirectWithCookies(new URL(safeNext(request.nextUrl.searchParams.get("next")), request.nextUrl), response);
  }

  return response;
}

function redirectWithCookies(url: URL, from: NextResponse) {
  const redirect = NextResponse.redirect(url);
  from.cookies.getAll().forEach((c) => redirect.cookies.set(c));
  return redirect;
}

export const config = {
  matcher: [
    // Everything except static assets, images and the PWA files.
    "/((?!_next/static|_next/image|favicon.ico|brand/|photos/|icons/|manifest.webmanifest|sw.js|offline|icon.png|.*\\.(?:png|jpg|jpeg|webp|svg|gif|ico|mp4|webm|pdf)$).*)",
  ],
};

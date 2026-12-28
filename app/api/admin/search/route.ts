import { NextResponse, type NextRequest } from "next/server";
import { can, getViewer, isStaff } from "@/lib/auth";
import { QUOTE_STAGES, isQuoteStatus } from "@/lib/hub/quote-stages";
import { listQuotesForStaff, quoteRef } from "@/lib/hub/quotes";
import { createClient } from "@/lib/supabase/server";
import { searchTerm } from "@/components/ui/pagination";
import { SEARCH_MIN, type StaffHit } from "@/lib/hub/staff-search";

const MAX = 6;

/**
 * The staff search box: people by name, agency or email; requests by the same,
 * the trip, the Booking number or the request number ("#1692"). Each kind is
 * read only by a role that may open its area, and again by row level security.
 */
export async function GET(request: NextRequest) {
  const viewer = await getViewer();
  if (!viewer || !isStaff(viewer.profile)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const typed = searchTerm(request.nextUrl.searchParams.get("q") ?? undefined);
  // "Request #1692", as the Hub writes it, is that request and never a person with those digits in their email.
  const q = typed.replace(/^(request\s*)?#\s*(?=\d)/i, "");
  const numbered = q !== typed;
  if (q.length < SEARCH_MIN) return NextResponse.json({ people: [], requests: [] });

  const supabase = await createClient();
  const [people, requests] = await Promise.all([
    !numbered && can(viewer, "agents", "read")
      ? supabase
          .from("agent_summary")
          .select("id, full_name, email, company")
          .eq("role", "agent")
          .or(["full_name", "email", "company"].map((c) => `${c}.ilike.%${q}%`).join(","))
          .order("last_activity_at", { ascending: false, nullsFirst: false })
          .order("id")
          .limit(MAX)
          .throwOnError()
          .then(({ data }) => data.map((p): StaffHit => ({ href: `/admin/agents/${p.id}`, title: p.full_name || p.email || "No name", detail: [p.company, p.full_name ? p.email : null].filter(Boolean).join(" · ") })))
      : [],
    can(viewer, "quotes", "read")
      ? // More than it shows, so the request with exactly this number can be put first.
        listQuotesForStaff({ filter: "all", q, from: 0, to: 49 }).then(({ rows }) =>
          rows
            .sort((a, b) => Number(String(b.id) === q) - Number(String(a.id) === q))
            .slice(0, MAX)
            .map((r): StaffHit => ({
              href: `/admin/quotes/${r.id}`,
              title: r.title ?? "",
              detail: [quoteRef({ id: r.id!, zoho_deal_number: r.zoho_deal_number }), r.advisor_name || r.advisor_email, r.quoting_since ? "Quoting" : isQuoteStatus(r.status ?? "") ? QUOTE_STAGES[r.status!].label : null].filter(Boolean).join(" · "),
            })),
        )
      : [],
  ]);
  return NextResponse.json({ people, requests });
}

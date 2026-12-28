import { NextResponse, type NextRequest } from "next/server";
import { closeHostMatch, hostSuggestions, isNewAgency } from "@/lib/hub/host-match";
import { listHostAgencies } from "@/lib/hub/profile-sync";

/** Fewer than the profile form shows: this one also answers people who are not signed in yet. */
const MAX_SUGGESTIONS = 8;

/**
 * Host agency names for the box on the sign-up form: the verified agencies that
 * contain what was typed (from 2 letters on), the one the advisor most likely
 * meant when the name is a near miss ("Did you mean …?"), and whether it is new.
 *
 * The same source and rules as the profile form (listHostAgencies). Open to
 * visitors, because the question is asked before an account exists: it returns
 * names only, a handful at a time, never ids or anything about an advisor.
 */
export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 200);
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
  if (q.length < 2) return NextResponse.json({ suggestions: [], didYouMean: null, isNew: false }, { headers });
  const names = (await listHostAgencies(2500)).map((a) => a.name);
  return NextResponse.json({ suggestions: hostSuggestions(q, names, MAX_SUGGESTIONS), didYouMean: closeHostMatch(q, names), isNew: isNewAgency(q, names) }, { headers });
}

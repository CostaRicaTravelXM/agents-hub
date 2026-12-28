import "server-only";
import { cookies } from "next/headers";
import { createServiceClient } from "@/lib/supabase/server";
import type { QuoteThread } from "@/lib/hub/quotes";
import { LINK_COOKIE, LINK_DAYS, hashToken, looksLikeToken, newToken, sameHash, type LinkState } from "@/lib/hub/quote-link-token";

type Service = ReturnType<typeof createServiceClient>;

/** The request an outbox payload asks a link for ('quote_access'), or null. */
export function quoteAccessOf(payload: unknown): number | null {
  const v = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>).quote_access : null;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * Makes the link for an email that is about to leave. The token exists only in
 * that email: the database gets its hash. Every earlier link of the request
 * stops working. Null when the request is not one the team created.
 * Throws when the database cannot be written, so the email is tried again.
 */
export async function issueQuoteLink(supabase: Service, quoteId: number, outboxId: number | null): Promise<string | null> {
  const token = newToken();
  const { data, error } = await supabase.rpc("hub_quote_issue_access", { p_quote: quoteId, p_hash: hashToken(token), ...(outboxId ? { p_outbox: outboxId } : {}), p_days: LINK_DAYS });
  if (error) throw new Error(`The link for the email could not be made: ${error.message}`);
  return data ? `/q/${token}` : null;
}

export type OpenLink = {
  tokenId: number;
  quoteId: number;
  /** The advisor the request belongs to. */
  userId: string;
  state: LinkState;
  expiresAt: string;
  /** Set when the link belongs to a person in copy: it reads the request and can do nothing else. */
  colleagueId: number | null;
};

/**
 * The link for the email of one person in copy. Like the advisor's, the token
 * exists only in that email; it replaces that person's earlier link. Null when
 * they are no longer in copy or the request was cancelled: nothing is sent then.
 */
export async function issueColleagueLink(supabase: Service, colleagueId: number, outboxId: number | null): Promise<string | null> {
  const token = newToken();
  const { data, error } = await supabase.rpc("hub_quote_issue_colleague_access", { p_colleague: colleagueId, p_hash: hashToken(token), ...(outboxId ? { p_outbox: outboxId } : {}), p_days: LINK_DAYS });
  if (error) throw new Error(`The link for the email could not be made: ${error.message}`);
  return data ? `/q/${token}` : null;
}

/** What a token opens. Null for one the Hub never made (or a garbled one). `touch` counts the visit. */
export async function readLinkToken(token: string | null | undefined, touch = false): Promise<OpenLink | null> {
  if (!looksLikeToken(token)) return null;
  const hash = hashToken(token);
  const supabase = createServiceClient();
  const { data, error } = await supabase.rpc("hub_quote_use_access", { p_hash: hash, p_touch: touch });
  const row = data?.[0];
  if (error || !row) return null;
  // The row was found by its hash; compared once more in constant time before it is trusted.
  const { data: stored } = await supabase.from("hub_quote_access_tokens").select("token_hash, colleague_id").eq("id", row.token_id).maybeSingle();
  if (!stored || !sameHash(stored.token_hash, hash)) return null;
  return { tokenId: row.token_id, quoteId: row.quote_id, userId: row.user_id, state: row.state as LinkState, expiresAt: row.expires_at, colleagueId: stored.colleague_id };
}

/** The link this browser holds (the httpOnly cookie set by /q/[token]). */
export async function currentLink(): Promise<OpenLink | null> {
  return readLinkToken((await cookies()).get(LINK_COOKIE)?.value);
}

export function linkCookie(expiresAt: string) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    // Only the link pages get it: it is never sent to the rest of the Hub.
    path: "/quote-link",
    expires: new Date(expiresAt),
  };
}

/**
 * The one request a link opens, read for a visitor who is not signed in. Nothing else of the account is read.
 * The advisor's own link exists only for a request the team created; a person in copy can be on any request.
 */
export async function getLinkThread(quoteId: number, opts: { anyOrigin?: boolean } = {}): Promise<QuoteThread | null> {
  const supabase = createServiceClient();
  const [{ data: quote }, { data: messages }, { data: proposals }] = await Promise.all([
    supabase.from("hub_quote_requests").select("*, advisor:profiles!hub_quote_requests_agent_id_fkey(full_name, email, company)").eq("id", quoteId).in("staff_created", opts.anyOrigin ? [true, false] : [true]).maybeSingle(),
    supabase.from("hub_quote_messages").select("*, sender:profiles(full_name)").eq("quote_id", quoteId).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(300),
    supabase.from("hub_quote_proposals").select("*").eq("quote_id", quoteId).order("version", { ascending: false }),
  ]);
  if (!quote) return null;
  // A visitor is shown "TravelXM", never a team member's name.
  return { quote, messages: (messages ?? []).reverse().map((m) => ({ ...m, sender: m.from_staff ? null : m.sender })), proposals: proposals ?? [] };
}

export type LinkStatus = {
  /** The latest email with a link: is it waiting, sent, or did it fail? */
  email: { status: string; createdAt: string; sentAt: string | null; error: string | null } | null;
  link: { createdAt: string; expiresAt: string; state: LinkState; lastUsedAt: string | null; uses: number; revokedReason: string | null } | null;
};

/** For the team, on the request's page in Admin. The caller has checked the role. */
export async function getLinkStatus(quoteId: number): Promise<LinkStatus> {
  const supabase = createServiceClient();
  const [{ data: mail }, { data: token }] = await Promise.all([
    supabase.from("hub_email_outbox").select("status, created_at, sent_at, last_error").eq("kind", "quote").eq("payload->>quote_access", String(quoteId)).order("id", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("hub_quote_access_tokens").select("created_at, expires_at, revoked_at, revoked_reason, last_used_at, use_count").eq("quote_id", quoteId).is("colleague_id", null).order("id", { ascending: false }).limit(1).maybeSingle(),
  ]);
  return {
    email: mail ? { status: mail.status, createdAt: mail.created_at, sentAt: mail.sent_at, error: mail.last_error } : null,
    link: token
      ? {
          createdAt: token.created_at,
          expiresAt: token.expires_at,
          state: token.revoked_at ? "revoked" : new Date(token.expires_at).getTime() <= Date.now() ? "expired" : "ok",
          lastUsedAt: token.last_used_at,
          uses: token.use_count,
          revokedReason: token.revoked_reason,
        }
      : null,
  };
}

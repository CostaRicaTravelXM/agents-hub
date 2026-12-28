/**
 * The link in the email about a request the team created, and the 6-digit code
 * that confirms the visitor is the advisor. Pure (node:crypto only), so the
 * rules are unit tested. The database keeps hashes, never the token or the code.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/** How long the button in the email works. Decided by the owner. */
export const LINK_DAYS = 5;
/** The last line of an email whose button is such a link. */
export const LINK_NOTE = `The button works for ${LINK_DAYS} days. After that, the same page sends you a new one.`;
export const LINK_COOKIE = "hub_quote_link";
/** A token the browser showed that no longer works: only tells the "send me a new link" form which request it was. */
export const LINK_COOKIE_OLD = "hub_quote_link_old";
export const CODE_MINUTES = 10;

/** 32 random bytes, written with letters, digits, - and _ (43 characters). */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function looksLikeToken(v: unknown): v is string {
  return typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v);
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Compares two hashes in constant time. */
export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** What was typed, digits only: people paste "123 456" or "123-456". */
export function cleanCode(v: unknown): string | null {
  const digits = typeof v === "string" ? v.replace(/\D/g, "") : "";
  return digits.length === 6 ? digits : null;
}

/** Bound to the link it was asked for, so a code is no use with another link. */
export function hashCode(tokenId: number, code: string): string {
  return createHash("sha256").update(`${tokenId}:${code}`, "utf8").digest("hex");
}

/** "a•••@agency.com": enough for the owner to recognise it, not enough for a stranger to learn it. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "your email address";
  return `${email[0]}•••${email.slice(at)}`;
}

export type LinkState = "ok" | "expired" | "revoked";

/**
 * What a visitor holding a link gets.
 *  - "own": signed in as the advisor the link is for: straight to the request.
 *  - "other": signed in as someone else: nothing is shown until they switch.
 *  - "view": not signed in: that one request, to read.
 *  - "ask": no usable link: the page asks for the email and sends a new one.
 */
export function linkOutcome(link: { state: LinkState; userId: string; colleagueId?: number | null } | null, signedInAs: string | null): "own" | "other" | "view" | "ask" {
  if (!link || link.state !== "ok") return "ask";
  if (!signedInAs) return "view";
  if (signedInAs === link.userId) return "own";
  // A person in copy only reads, whoever they are signed in as: there is no account to keep apart.
  return link.colleagueId ? "view" : "other";
}

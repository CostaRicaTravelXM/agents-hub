import "server-only";
import { env } from "@/lib/env";
import { zohoTokens } from "@/lib/zoho/token";
import type { ZohoResult } from "@/lib/zoho/client";

/**
 * Zoho Mail API, reading one mailbox. Only GET requests: with its permissions
 * (ZohoMail.accounts.READ, folders.READ, messages.READ) nothing can be sent,
 * moved, marked or deleted. Nothing here throws.
 */

const TIMEOUT_MS = 20_000;
const tokens = zohoTokens(() => env.zohoMail);

export const mailboxConfigured = () => Boolean(env.zohoMail);
/** Only for tests: forget the access token. */
export const resetMailToken = tokens.reset;

/** `gone`: Zoho answered that it cannot give this one; asking again will not help. */
export type MailResult<T> = ZohoResult<T> & { gone?: boolean };

async function get<T>(path: string, retry = true): Promise<MailResult<T>> {
  const cfg = env.zohoMail;
  if (!cfg) return { ok: false, reason: "not_configured", message: "The mailbox is not connected" };
  const token = await tokens.get();
  if (!token.ok) return token;
  try {
    const res = await fetch(`${cfg.apiUrl}/api${path}`, { headers: { Authorization: `Zoho-oauthtoken ${token.data}`, Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (res.status === 401 && retry) {
      const fresh = await tokens.get(true);
      return fresh.ok ? get<T>(path, false) : fresh;
    }
    const json = (await res.json().catch(() => null)) as { data?: T; status?: { description?: string } } | null;
    if (!res.ok || json?.data === undefined) return { ok: false, reason: "http", message: `Zoho Mail responded ${res.status}: ${json?.status?.description ?? "no details"}`, gone: res.status === 400 || res.status === 404 };
    return { ok: true, data: json.data };
  } catch (e) {
    return { ok: false, reason: "network", message: e instanceof Error ? e.message : String(e) };
  }
}

export type Inbox = { accountId: string; folderId: string };
export type InboxItem = { messageId: string; receivedTime: string; subject?: string; fromAddress?: string };

type Account = { accountId: string; primaryEmailAddress?: string; mailboxAddress?: string; emailAddress?: { mailId?: string }[] };

/** The inbox of the mailbox advisors reply to. Any other mailbox of the same Zoho user is never opened. */
export async function openInbox(): Promise<MailResult<Inbox>> {
  const mailbox = env.zohoMail?.mailbox;
  const accounts = await get<Account[]>("/accounts");
  if (!accounts.ok) return accounts;
  const account = accounts.data.find((a) => [a.primaryEmailAddress, a.mailboxAddress, ...(a.emailAddress ?? []).map((e) => e.mailId)].some((v) => v?.toLowerCase() === mailbox));
  if (!account) return { ok: false, reason: "auth", message: `The Zoho connection does not open ${mailbox}. It has to be made while signed in to that mailbox.` };
  const folders = await get<{ folderId: string; folderType?: string }[]>(`/accounts/${account.accountId}/folders`);
  if (!folders.ok) return folders;
  const inbox = folders.data.find((f) => f.folderType === "Inbox");
  return inbox ? { ok: true, data: { accountId: account.accountId, folderId: inbox.folderId } } : { ok: false, reason: "http", message: "The mailbox has no Inbox folder" };
}

export const INBOX_PAGE = 200;

/** One page of the inbox, newest first. `start` counts from 1. */
export const listInbox = (box: Inbox, start: number) => get<InboxItem[]>(`/accounts/${box.accountId}/messages/view?folderId=${box.folderId}&start=${start}&limit=${INBOX_PAGE}&sortBy=date&sortorder=false`);

/** The whole email as it was sent: headers, text and files. */
export async function originalEmail(accountId: string, messageId: string): Promise<MailResult<string>> {
  const res = await get<{ content?: string }>(`/accounts/${accountId}/messages/${encodeURIComponent(messageId)}/originalmessage`);
  if (!res.ok) return res;
  return res.data.content ? { ok: true, data: res.data.content } : { ok: false, reason: "http", message: "Zoho Mail sent an empty email", gone: true };
}

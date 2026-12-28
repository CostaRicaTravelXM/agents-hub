function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Missing environment variable ${name}. Copy .env.example to .env.local.`);
  return value;
}

/**
 * A local or preview copy must not write to the real Zoho or email real people, even
 * with the real keys in it. Fails open: only a copy that shows it is one is held back,
 * so production never depends on VERCEL_ENV being there.
 */
const isCopy = () => process.env.VERCEL_ENV === "preview" || process.env.VERCEL_ENV === "development" || process.env.NODE_ENV !== "production";
const isLocalHost = (host: string) => ["localhost", "127.0.0.1", "::1", "[::1]"].includes(host.toLowerCase());
const isLocalUrl = (url: string) => URL.canParse(url) && isLocalHost(new URL(url).hostname);
const zohoHeldBack = (...urls: string[]) => isCopy() && process.env.ZOHO_ALLOW_WRITES !== "1" && !urls.every(isLocalUrl);

export const env = {
  get supabaseUrl() {
    return required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
  },
  get supabaseAnonKey() {
    return required("NEXT_PUBLIC_SUPABASE_ANON_KEY", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  },
  get supabaseServiceKey() {
    return process.env.SUPABASE_SERVICE_ROLE_KEY;
  },
  get appUrl() {
    return process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  },
  /**
   * Shared auth cookie domain (".travelxm.com" in production) so one sign-in
   * covers the Agents Hub and the Agent Portal. Unset locally: host-only cookies,
   * which localhost already shares across ports.
   */
  get authCookieDomain() {
    return process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN || undefined;
  },
  get googleAuth() {
    return process.env.NEXT_PUBLIC_GOOGLE_AUTH === "true";
  },
  /** Reads the marketing folder for the gallery. Server only. Unset: the page links out to Drive instead. */
  get googleDriveApiKey() {
    return process.env.GOOGLE_DRIVE_API_KEY || undefined;
  },
  /** Only ever overridden to point at a stand-in server during local checks. */
  get googleDriveApiUrl() {
    return process.env.GOOGLE_DRIVE_API_URL || "https://www.googleapis.com/drive/v3/files";
  },
  /** n8n "TravelXM — Agents Hub" webhook: creates the Zoho lead after sign-up. Unset skips the hand-off. */
  get n8nAgentsWebhookUrl() {
    const url = process.env.N8N_AGENTS_WEBHOOK_URL;
    return url && !zohoHeldBack(url) ? url : undefined;
  },
  /**
   * Zoho CRM API (a dedicated Self Client, narrow scopes; see docs/THANKSGIVING.md).
   * With all three set, the Hub writes leads to Zoho itself and n8n is no longer used.
   * A local or preview copy counts as not connected, unless ZOHO_ALLOW_WRITES=1.
   */
  get zoho() {
    const clientId = process.env.ZOHO_CLIENT_ID;
    const clientSecret = process.env.ZOHO_CLIENT_SECRET;
    const refreshToken = process.env.ZOHO_REFRESH_TOKEN;
    // Data centre: accounts.zoho.com / zohoapis.com (US), .eu, .in, .com.au, .jp, zohocloud.ca.
    const accountsUrl = (process.env.ZOHO_ACCOUNTS_URL || "https://accounts.zoho.com").replace(/\/$/, "");
    const apiUrl = (process.env.ZOHO_API_URL || "https://www.zohoapis.com").replace(/\/$/, "");
    if (!clientId || !clientSecret || !refreshToken || zohoHeldBack(accountsUrl, apiUrl)) return undefined;
    return { clientId, clientSecret, refreshToken, accountsUrl, apiUrl };
  },
  /**
   * The mailbox the Hub sends its own email from (Admin → Reports): the same SMTP
   * account Supabase Auth uses for sign-in emails. Unset: reports cannot be sent.
   * A local or preview copy only reaches a mail catcher on the same machine, unless MAIL_ALLOW_REAL=1.
   */
  get smtp() {
    const host = process.env.SMTP_HOST;
    const sender = process.env.SMTP_SENDER_EMAIL || process.env.SMTP_USER;
    if (!host || !sender) return undefined;
    if (isCopy() && process.env.MAIL_ALLOW_REAL !== "1" && !isLocalHost(host)) return undefined;
    const port = Number(process.env.SMTP_PORT) || 465;
    return {
      host,
      port,
      user: process.env.SMTP_USER || undefined,
      pass: process.env.SMTP_PASS || undefined,
      sender,
      senderName: process.env.SMTP_SENDER_NAME || "TravelXM Agents Hub",
    };
  },
  /**
   * Admin → Tools → Email images: the public bucket email images are hosted in. It is not
   * one of the Hub's media buckets, because emails already sent point at its address.
   * Endpoint and keys fall back to the Hub's own storage account. Unset: the tool says so.
   */
  get emailImages() {
    const bucket = process.env.EMAIL_R2_BUCKET;
    const publicUrl = process.env.EMAIL_R2_PUBLIC_URL;
    const endpoint = process.env.EMAIL_R2_ENDPOINT || process.env.R2_ENDPOINT;
    const accessKeyId = process.env.EMAIL_R2_ACCESS_KEY_ID || process.env.R2_ACCESS_KEY_ID;
    const secretAccessKey = process.env.EMAIL_R2_SECRET_ACCESS_KEY || process.env.R2_SECRET_ACCESS_KEY;
    if (!bucket || !publicUrl || !endpoint || !accessKeyId || !secretAccessKey) return undefined;
    return { bucket, publicUrl: publicUrl.replace(/\/+$/, ""), endpoint: endpoint.replace(/\/+$/, ""), accessKeyId, secretAccessKey };
  },
  /** Where "Open in Zoho CRM" links point. Set it to .../crm/org<number> if the team uses more than one Zoho organisation. */
  get zohoCrmWebUrl() {
    return (process.env.ZOHO_CRM_WEB_URL || "https://crm.zoho.com/crm").replace(/\/+$/, "");
  },
  /** The shared mailboxes emailed about every quote request. Team accounts get the bell only. */
  get quoteStaffEmails() {
    return (process.env.QUOTE_STAFF_EMAILS ?? "")
      .split(/[,;\s]+/)
      .map((v) => v.trim().toLowerCase())
      .filter((v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v));
  },
  /**
   * The mailbox an advisor writes to when they press Reply on a quote email (reservations).
   * Unset: those emails say that replies are not read.
   */
  get quoteReplyTo() {
    const v = process.env.QUOTE_REPLY_TO?.trim().toLowerCase();
    return v && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? v : undefined;
  },
  /**
   * Reading that mailbox (docs/QUOTES.md): a Zoho connection of its own, made by the person who
   * signs in to it, with three read-only permissions. It cannot send, move or delete anything.
   * A local or preview copy counts as not connected: advisors' emails are not copied to it.
   */
  get zohoMail() {
    const clientId = process.env.ZOHO_MAIL_CLIENT_ID;
    const clientSecret = process.env.ZOHO_MAIL_CLIENT_SECRET;
    const refreshToken = process.env.ZOHO_MAIL_REFRESH_TOKEN;
    const mailbox = this.quoteReplyTo;
    const accountsUrl = (process.env.ZOHO_ACCOUNTS_URL || "https://accounts.zoho.com").replace(/\/$/, "");
    const apiUrl = (process.env.ZOHO_MAIL_API_URL || "https://mail.zoho.com").replace(/\/$/, "");
    if (!clientId || !clientSecret || !refreshToken || !mailbox || zohoHeldBack(accountsUrl, apiUrl)) return undefined;
    return { clientId, clientSecret, refreshToken, accountsUrl, apiUrl, mailbox };
  },
  /** How many announcement emails one run of the queue may send, to stay under the mailbox limit. */
  get announcementBatch() {
    const n = Number(process.env.HUB_ANNOUNCEMENT_BATCH);
    return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 500) : 40;
  },
  /**
   * How many emails the Hub may send in one UTC day before announcements wait for the
   * next day. Emails about quotes and system emails are always sent. Default 300.
   */
  get dailyEmailCap() {
    const n = Number(process.env.HUB_DAILY_EMAIL_CAP);
    return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 100_000) : 300;
  },
  /** Vercel sends this as a bearer token when it calls /api/cron/*. Unset: the job refuses to run. */
  get cronSecret() {
    return process.env.CRON_SECRET || undefined;
  },
  /** Cloudflare Turnstile for creating an account. Unset skips the check. */
  get turnstile() {
    const siteKey = process.env.TURNSTILE_SITE_KEY;
    const secret = process.env.TURNSTILE_SECRET_KEY;
    return siteKey && secret ? { siteKey, secret } : undefined;
  },
};

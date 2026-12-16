function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Missing environment variable ${name}. Copy .env.example to .env.local.`);
  return value;
}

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
    return process.env.N8N_AGENTS_WEBHOOK_URL || undefined;
  },
  /**
   * Zoho CRM API (a dedicated Self Client, narrow scopes; see docs/THANKSGIVING.md).
   * With all three set, the Hub writes leads to Zoho itself and n8n is no longer used.
   */
  get zoho() {
    const clientId = process.env.ZOHO_CLIENT_ID;
    const clientSecret = process.env.ZOHO_CLIENT_SECRET;
    const refreshToken = process.env.ZOHO_REFRESH_TOKEN;
    if (!clientId || !clientSecret || !refreshToken) return undefined;
    return {
      clientId,
      clientSecret,
      refreshToken,
      /** Data centre: accounts.zoho.com / zohoapis.com (US), .eu, .in, .com.au, .jp, zohocloud.ca. */
      accountsUrl: (process.env.ZOHO_ACCOUNTS_URL || "https://accounts.zoho.com").replace(/\/$/, ""),
      apiUrl: (process.env.ZOHO_API_URL || "https://www.zohoapis.com").replace(/\/$/, ""),
    };
  },
  /**
   * The mailbox the Hub sends its own email from (Admin → Reports): the same SMTP
   * account Supabase Auth uses for sign-in emails. Unset: reports cannot be sent.
   */
  get smtp() {
    const host = process.env.SMTP_HOST;
    const sender = process.env.SMTP_SENDER_EMAIL || process.env.SMTP_USER;
    if (!host || !sender) return undefined;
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
  /** Extra addresses told about every quote request (a shared mailbox), on top of the team accounts whose role answers quotes. */
  get quoteStaffEmails() {
    return (process.env.QUOTE_STAFF_EMAILS ?? "")
      .split(/[,;\s]+/)
      .map((v) => v.trim().toLowerCase())
      .filter((v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v));
  },
  /** How many announcement emails one run of the queue may send, to stay under the mailbox limit. */
  get announcementBatch() {
    const n = Number(process.env.HUB_ANNOUNCEMENT_BATCH);
    return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 500) : 40;
  },
  /** Vercel sends this as a bearer token when it calls /api/cron/*. Unset: the job refuses to run. */
  get cronSecret() {
    return process.env.CRON_SECRET || undefined;
  },
  /** Cloudflare Turnstile for the public gift page. Unset skips the check. */
  get turnstile() {
    const siteKey = process.env.TURNSTILE_SITE_KEY;
    const secret = process.env.TURNSTILE_SECRET_KEY;
    return siteKey && secret ? { siteKey, secret } : undefined;
  },
};

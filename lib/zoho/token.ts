import type { ZohoFailure, ZohoResult } from "@/lib/zoho/client";

export type ZohoLogin = { clientId: string; clientSecret: string; refreshToken: string; accountsUrl: string };

const fail = (reason: ZohoFailure["reason"], message: string): ZohoFailure => ({ ok: false, reason, message });

/** Access tokens for one Zoho connection, kept until a minute before they end. `login` is read on every call. */
export function zohoTokens(login: () => ZohoLogin | undefined, timeout = 8_000) {
  let cached: { token: string; expiresAt: number; key: string } | null = null;
  let refreshing: Promise<ZohoResult<string>> | null = null;
  return {
    /** Only for tests: forget the access token. */
    reset() {
      cached = null;
      refreshing = null;
    },
    async get(force = false): Promise<ZohoResult<string>> {
      const cfg = login();
      if (!cfg) return fail("not_configured", "Zoho is not connected");
      if (!force && cached && cached.key === cfg.refreshToken && cached.expiresAt > Date.now() + 60_000) return { ok: true, data: cached.token };
      // One refresh at a time: Zoho limits how many tokens a client may request per minute.
      refreshing ??= (async (): Promise<ZohoResult<string>> => {
        try {
          const res = await fetch(`${cfg.accountsUrl}/oauth/v2/token`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ grant_type: "refresh_token", client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: cfg.refreshToken }),
            signal: AbortSignal.timeout(timeout),
            cache: "no-store",
          });
          const body = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number; error?: string } | null;
          if (!res.ok || !body?.access_token) return fail("auth", `Zoho refused the refresh token (${body?.error ?? res.status})`);
          cached = { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000, key: cfg.refreshToken };
          return { ok: true, data: body.access_token };
        } catch (e) {
          return fail("network", e instanceof Error ? e.message : String(e));
        } finally {
          refreshing = null;
        }
      })();
      return refreshing;
    },
  };
}

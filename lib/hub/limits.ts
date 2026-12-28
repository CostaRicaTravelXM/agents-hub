import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { env } from "@/lib/env";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * What public forms and links lean on to stay safe: the visitor's address, a
 * per-key allowance, the Cloudflare bot check, and where email links point.
 */

function secret() {
  const s = process.env.AUTH_RECOVERY_SECRET || env.supabaseServiceKey;
  if (!s) throw new Error("Set AUTH_RECOVERY_SECRET (or SUPABASE_SERVICE_ROLE_KEY) to hash rate-limit keys");
  return s;
}

function hash(value: string) {
  return createHash("sha256").update(`${secret()}:${value}`).digest("base64url").slice(0, 32);
}

export async function clientIp() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

/** True while this key is inside its allowance. Fails open: a database hiccup must not lock advisors out. */
export async function allow(bucket: string, key: string, max: number, windowSeconds: number) {
  try {
    const { data, error } = await createServiceClient().rpc("hub_rate_allow", {
      p_bucket: bucket,
      p_key: hash(key),
      p_max: max,
      p_window_seconds: windowSeconds,
    });
    return error ? true : data !== false;
  } catch {
    return true;
  }
}

/** Cloudflare Turnstile. Passes when the keys are not set. */
export async function passesTurnstile(token: string | null | undefined, ip: string) {
  const cfg = env.turnstile;
  if (!cfg) return true;
  if (!token) return false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret: cfg.secret, response: token, ...(ip !== "unknown" ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(5_000),
    });
    const body = (await res.json()) as { success?: boolean };
    return body.success === true;
  } catch {
    return false;
  }
}

/** Where email links should point. Read inside the request, before any after() callback. */
export async function appOrigin() {
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL;
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
}

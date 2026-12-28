import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "@/lib/env";

/** Names in this order: Zoho, the n8n hand-off, the mailbox. */
const reaches = () => [Boolean(env.zoho), Boolean(env.n8nAgentsWebhookUrl), Boolean(env.smtp)];

describe("a copy of the Hub never writes to the real Zoho or emails real people", () => {
  beforeEach(() => {
    const vars = {
      ZOHO_CLIENT_ID: "id", ZOHO_CLIENT_SECRET: "secret", ZOHO_REFRESH_TOKEN: "refresh", ZOHO_ACCOUNTS_URL: "", ZOHO_API_URL: "",
      N8N_AGENTS_WEBHOOK_URL: "https://n8n.test/hook", SMTP_HOST: "smtp.real.test", SMTP_SENDER_EMAIL: "hub@x.test",
      ZOHO_ALLOW_WRITES: "", MAIL_ALLOW_REAL: "", VERCEL_ENV: undefined, NODE_ENV: "production",
    };
    for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("production always reaches them, also where VERCEL_ENV is missing", () => {
    expect(reaches()).toEqual([true, true, true]);
    vi.stubEnv("VERCEL_ENV", "production");
    expect(reaches()).toEqual([true, true, true]);
  });

  it("a preview, a development deployment and a computer do not", () => {
    for (const vercel of ["preview", "development"]) {
      vi.stubEnv("VERCEL_ENV", vercel);
      expect(reaches()).toEqual([false, false, false]);
    }
    vi.stubEnv("VERCEL_ENV", undefined);
    vi.stubEnv("NODE_ENV", "development");
    expect(reaches()).toEqual([false, false, false]);
  });

  it("unless each is allowed by name", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ZOHO_ALLOW_WRITES", "1");
    expect(reaches()).toEqual([true, true, false]);
    vi.stubEnv("ZOHO_ALLOW_WRITES", "");
    vi.stubEnv("MAIL_ALLOW_REAL", "1");
    expect(reaches()).toEqual([false, false, true]);
  });

  it("or answered by this same machine", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SMTP_HOST", "127.0.0.1");
    vi.stubEnv("N8N_AGENTS_WEBHOOK_URL", "http://localhost:5678/hook");
    vi.stubEnv("ZOHO_API_URL", "http://[::1]:9999");
    // Only half of Zoho is local: the token would still come from the real one.
    expect(reaches()).toEqual([false, true, true]);
    vi.stubEnv("ZOHO_ACCOUNTS_URL", "http://127.0.0.1:9999");
    expect(reaches()).toEqual([true, true, true]);
  });
});

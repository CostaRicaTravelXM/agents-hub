import { beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { safeNext } from "@/lib/utils";

const session = vi.hoisted(() => ({ sub: "user" as string | null }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getClaims: async () => ({ data: { claims: session.sub ? { sub: session.sub } : null } }) } }) }));

const HUB = "https://hub.test";
/** Every way we know to dress up "//evil.com". */
const EVIL = ["//evil.com", "/\\evil.com", "\\\\evil.com", "/\t/evil.com", "/\n/evil.com", "/\r\\evil.com", "\t//evil.com", " //evil.com", "https://evil.com", "https:evil.com", "javascript:alert(1)", "evil.com", "%2F%2Fevil.com", "/%2Fevil.com", "/%5Cevil.com", "/%09/evil.com", "/.//evil.com"];

beforeAll(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test");
});

const loginWith = async (next: string) => {
  session.sub = "user";
  const res = await proxy(new NextRequest(`${HUB}/login?next=${encodeURIComponent(next)}`));
  return new URL(res.headers.get("location")!);
};

describe("where a login link leads", () => {
  it("keeps the filter of the page that was asked for", async () => {
    expect(safeNext("/courses?category=beaches&q=a%20b")).toBe("/courses?category=beaches&q=a%20b");
    expect((await loginWith("/courses?category=beaches&q=a%20b")).href).toBe(`${HUB}/courses?category=beaches&q=a%20b`);
    expect((await loginWith("/quotes/12")).href).toBe(`${HUB}/quotes/12`);
  });

  it("asks for the login with the whole address, filter included", async () => {
    session.sub = null;
    const res = await proxy(new NextRequest(`${HUB}/courses?category=beaches`));
    expect(new URL(res.headers.get("location")!).searchParams.get("next")).toBe("/courses?category=beaches");
  });

  it("never leaves the Hub", async () => {
    for (const next of EVIL) {
      expect(new URL(safeNext(next), HUB).host, JSON.stringify(next)).toBe("hub.test");
      expect((await loginWith(next)).host, JSON.stringify(next)).toBe("hub.test");
    }
    expect(safeNext("/\t/evil.com")).toBe("/dashboard");
  });
});

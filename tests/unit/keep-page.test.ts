import { describe, expect, it } from "vitest";
import { notFound, redirect } from "next/navigation";
import { keepPage } from "@/lib/keep-page";

describe("a server action without connection", () => {
  it("answers with a message instead of breaking the page", async () => {
    const submit = keepPage(async (): Promise<{ ok: true }> => {
      throw new TypeError("Failed to fetch");
    });
    const first = await submit();
    expect(first).toMatchObject({ ok: false, error: expect.stringContaining("internet connection") });
    // A new object each time: a form that fails twice says so twice.
    expect(await submit()).not.toBe(first);
  });

  it("passes on the real answer, and the arguments", async () => {
    expect(await keepPage(async (a: number, b: number) => a + b)(2, 3)).toBe(5);
  });

  it("lets redirects and not found through", async () => {
    await expect(keepPage(async () => redirect("/login"))()).rejects.toThrow("NEXT_REDIRECT");
    await expect(keepPage(async () => notFound())()).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
  });
});

import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname), "server-only": path.resolve(__dirname, "tests/unit/server-only-stub.ts") } },
  test: { include: ["tests/unit/**/*.test.ts"], environment: "node", // The tests answer for Zoho and the mailbox themselves (lib/env.ts).
    env: { ZOHO_ALLOW_WRITES: "1", MAIL_ALLOW_REAL: "1" } },
});

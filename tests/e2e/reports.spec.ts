import { expect, test } from "@playwright/test";
import { adminClient } from "./admin-client";
import { MAILPIT, signIn } from "./helpers";

/** The newest email in Mailpit to this address whose subject contains `subject`. */
async function findMail(to: string, subject: string) {
  const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:"${to}" subject:"${subject}"`)}`);
  const { messages } = (await res.json()) as { messages: { ID: string; Subject: string; To: { Address: string }[] }[] };
  return messages[0] ?? null;
}

test.describe("admin reports", () => {
  test("content managers do not see Reports", async ({ page }) => {
    await signIn(page, "content@travelxm.test");
    await page.goto("/admin");
    await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Courses", exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Reports", exact: true })).toHaveCount(0);
    await page.goto("/admin/reports");
    await expect(page).toHaveURL(/\/admin$/);
  });

  test("create a report, preview it, send a test and send it to the list", async ({ page }) => {
    const name = `E2E completions ${Date.now()}`;
    const boss = `boss-${Date.now()}@reports.test`;
    await signIn(page, "admin@travelxm.test");
    await page.goto("/admin");
    await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Reports", exact: true }).click();
    await page.getByRole("link", { name: "New report" }).first().click();

    await page.getByLabel("Report name").fill(name);
    await expect(page.getByLabel("How often")).toHaveValue("semimonthly");
    await page.getByLabel("Send to").fill("not-an-email");
    await page.getByLabel("Send to").press("Enter");
    await expect(page.getByText("is not a valid email address")).toBeVisible();
    await page.getByLabel("Send to").fill(boss);
    await page.getByLabel("Send to").press("Enter");
    await page.getByLabel("Send to").fill("second@reports.test");
    await page.getByLabel("Send to").press("Enter");
    await expect(page.getByRole("list", { name: "Recipients" }).getByRole("listitem")).toHaveCount(2);
    await page.getByLabel("Opening note").fill("Hello from the e2e run.");
    await page.getByRole("button", { name: "Create report" }).click();
    await page.waitForURL(/\/admin\/reports\/[0-9a-f-]{36}/);
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();

    // The preview is the email itself.
    const frame = page.frameLocator('iframe[title="Report preview"]');
    await expect(frame.getByRole("heading", { name, level: 1 })).toBeVisible();
    await expect(frame.getByText("Hello from the e2e run.")).toBeVisible();
    await expect(frame.getByRole("heading", { name: /^Completed all \d+ masterclasses$/ })).toBeVisible();
    await expect(frame.getByRole("heading", { name: "Totals per course" })).toBeVisible();

    // A test goes to the admin only.
    await page.getByRole("button", { name: "Send me a test" }).click();
    await expect(page.getByText("Test sent")).toBeVisible();
    await expect.poll(() => findMail("admin@travelxm.test", `[Test] ${name}`), { timeout: 15_000 }).not.toBeNull();
    expect(await findMail(boss, name)).toBeNull();

    // Send now goes to the whole list, in one message.
    await page.getByRole("button", { name: "Send now" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Send now" }).click();
    await expect(page.getByText("Report sent")).toBeVisible();
    await expect.poll(() => findMail(boss, name), { timeout: 15_000 }).not.toBeNull();
    const mail = (await findMail(boss, name))!;
    expect(mail.To.map((t) => t.Address).sort()).toEqual([boss, "second@reports.test"].sort());

    // Both sends are in the history; then pause and delete.
    await page.goto("/admin/reports");
    const history = page.getByRole("region", { name: "Sent recently" });
    await expect(history.getByRole("row").filter({ hasText: name }).filter({ has: page.getByText("Test", { exact: true }) })).toHaveCount(1);
    await expect(history.getByRole("row").filter({ hasText: name }).filter({ has: page.getByText("Sent by hand", { exact: true }) })).toHaveCount(1);
    await page.getByRole("switch", { name: `Send “${name}” automatically` }).click();
    await expect(page.getByText("Report paused")).toBeVisible();
    await page.getByRole("link", { name, exact: true }).first().click();
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await page.waitForURL(/\/admin\/reports$/);
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
  });

  test("the hourly job sends a report once its period has closed, and only once", async ({ request }) => {
    const db = adminClient();
    const name = `E2E scheduled ${Date.now()}`;
    const to = `scheduled-${Date.now()}@reports.test`;
    // A weekly report whose day was yesterday in Costa Rica: its last close is at most a day and a half old.
    const weekday = new Date(Date.now() - 30 * 3600_000).getUTCDay();
    const { data: schedule, error } = await db
      .from("hub_report_schedules")
      .insert({ name, recipients: [to], frequency: "weekly", weekday, created_at: new Date(Date.now() - 40 * 86400_000).toISOString() })
      .select("id")
      .single();
    expect(error).toBeNull();
    try {
      expect((await request.get("/api/cron/reports")).status()).toBe(401);
      expect((await request.get("/api/cron/reports", { headers: { authorization: "Bearer wrong" } })).status()).toBe(401);

      const headers = { authorization: "Bearer local-cron-secret" };
      const first = await request.get("/api/cron/reports", { headers });
      const body = (await first.json()) as { results: { schedule: string; outcome: string }[] };
      const mine = body.results.find((r) => r.schedule === name)!;
      const { data: runs } = await db.from("hub_report_runs").select("status, trigger").eq("schedule_id", schedule!.id);
      expect(mine.outcome).toBe("sent");
      expect(runs).toEqual([{ status: "sent", trigger: "schedule" }]);
      await expect.poll(() => findMail(to, name), { timeout: 15_000 }).not.toBeNull();

      const second = (await (await request.get("/api/cron/reports", { headers })).json()) as { results: { schedule: string; outcome: string }[] };
      expect(second.results.find((r) => r.schedule === name)!.outcome).toBe("already_sent");
      const { count } = await db.from("hub_report_runs").select("id", { count: "exact", head: true }).eq("schedule_id", schedule!.id);
      expect(count).toBe(1);
    } finally {
      await db.from("hub_report_schedules").delete().eq("id", schedule!.id);
    }
  });
});

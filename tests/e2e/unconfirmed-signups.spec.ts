import { expect, test } from "@playwright/test";
import { adminClient } from "./admin-client";
import { deleteFromMore, signIn } from "./helpers";

test.describe("sign-ups that never confirmed their email", () => {
  test("are hidden from Agents until asked for, and an admin can delete one", async ({ page }) => {
    const stamp = Date.now();
    const service = adminClient();
    const botEmail = `bot.${stamp}@e2e.test`;
    const invitedEmail = `invited.${stamp}@e2e.test`;
    const lastName = `Unconfirmed${stamp}`;
    const made = await Promise.all([
      service.auth.admin.createUser({ email: botEmail, email_confirm: false, user_metadata: { first_name: "xKqWzPl", last_name: lastName, is_independent: true, hub_signup: true } }),
      service.auth.admin.createUser({ email: invitedEmail, email_confirm: false, user_metadata: { first_name: "Ina", last_name: lastName, is_independent: true, hub_signup: true, staff_invite: true } }),
    ]);
    const ids = made.map((m) => m.data.user!.id);

    try {
      await signIn(page, "admin@travelxm.test");

      // The default list shows the invited advisor, not the unconfirmed sign-up.
      await page.goto(`/admin/agents?q=${lastName}`);
      await expect(page.getByText(invitedEmail)).toBeVisible();
      await expect(page.getByText(botEmail)).toHaveCount(0);

      // The filter shows only the unconfirmed sign-up.
      await page.getByRole("button", { name: "More filters" }).click();
      await page.getByRole("menuitem", { name: /^Unconfirmed \(\d+\)$/ }).click();
      await expect(page).toHaveURL(/unconfirmed=1/);
      await expect(page.getByText(botEmail)).toBeVisible();
      await expect(page.getByText("Email not confirmed")).toBeVisible();
      await expect(page.getByText(invitedEmail)).toHaveCount(0);

      // An invited account has no delete button.
      await page.goto(`/admin/agents/${ids[1]}`);
      await expect(page.getByText("Invited by the TravelXM team")).toBeVisible();
      await expect(page.getByRole("button", { name: "More", exact: true })).toHaveCount(0);

      // The unconfirmed sign-up can be deleted, after a confirmation.
      await page.goto(`/admin/agents/${ids[0]}`);
      await deleteFromMore(page, "Delete this account");
      await expect(page).toHaveURL(/\/admin\/agents\?unconfirmed=1/);
      const { data: gone } = await service.from("profiles").select("id").eq("id", ids[0]);
      expect(gone).toHaveLength(0);
    } finally {
      await Promise.all(ids.map((id) => service.auth.admin.deleteUser(id)));
    }
  });
});

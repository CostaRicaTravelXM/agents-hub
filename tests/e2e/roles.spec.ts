import { expect, test } from "@playwright/test";
import { adminClient } from "./admin-client";
import { deleteFromMore, openFold, PASSWORD, signIn } from "./helpers";

test.describe("roles and permissions", () => {
  test("content managers do not see Roles", async ({ page }) => {
    await signIn(page, "content@travelxm.test");
    await page.goto("/admin");
    const nav = page.getByRole("navigation", { name: "Admin" });
    await expect(nav.getByRole("link", { name: "Courses", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Roles", exact: true })).toHaveCount(0);
    await page.goto("/admin/roles");
    await expect(page).toHaveURL(/\/admin\/my-day$/);
  });

  test("an admin creates a role, gives it to someone, and that person gets exactly that", async ({ page, browser }) => {
    const stamp = Date.now();
    const roleName = `E2E Librarian ${stamp}`;
    const email = `librarian.${stamp}@e2e.test`;
    const service = adminClient();
    const { data: created, error } = await service.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { first_name: "Lia", last_name: `Librarian ${stamp}`, hub_signup: true },
    });
    expect(error).toBeNull();
    const userId = created.user!.id;

    try {
      await signIn(page, "admin@travelxm.test");
      await page.goto("/admin/roles");
      await expect(page.getByRole("heading", { name: "Roles", level: 1 })).toBeVisible();

      // Admin is shown but locked.
      // Inside the page: the navigation has its own "Admin" link, in the Agents view / Admin switch.
      await page.getByRole("main").getByRole("link", { name: "Admin", exact: true }).click();
      await expect(page.getByText("This role cannot be changed, so nobody can lock themselves out.")).toBeVisible();
      await expect(page.getByRole("checkbox", { name: "Books: Delete" })).toBeDisabled();
      await expect(page.getByRole("button", { name: "Save role" })).toHaveCount(0);

      // A new role: view books, edit links.
      await page.goto("/admin/roles");
      await page.getByRole("link", { name: "New role" }).click();
      await page.getByLabel("Role name").fill(roleName);
      await page.getByRole("checkbox", { name: "Books: View" }).click();
      await page.getByRole("checkbox", { name: "Links: Edit" }).click();
      // Edit brings View with it.
      await expect(page.getByRole("checkbox", { name: "Links: View" })).toBeChecked();
      await page.getByRole("button", { name: "Create role" }).click();
      await expect(page).toHaveURL(/\/admin\/roles\/[0-9a-f-]{36}$/);
      await expect(page.getByRole("checkbox", { name: "Books: View" })).toBeChecked();
      await expect(page.getByRole("checkbox", { name: "Books: Edit" })).not.toBeChecked();
      const roleUrl = page.url();

      // Give it to the new person from their page.
      await page.goto(`/admin/agents/${userId}`);
      await openFold(page, "What they can do");
      await page.getByLabel("Role").selectOption({ label: `${roleName} (Books, Links)` });
      await expect(page.getByText("Role updated")).toBeVisible();

      // The role now lists them and cannot be deleted while they hold it.
      await page.goto(roleUrl);
      await expect(page.getByRole("heading", { name: "People with this role (1)" })).toBeVisible();
      await expect(page.getByText("Give them another role before you delete this one.")).toBeVisible();
      await expect(page.getByRole("button", { name: "More", exact: true })).toHaveCount(0);

      // The team page shows the role by name.
      await page.goto("/admin/team");
      await expect(page.getByRole("row", { name: new RegExp(`Lia Librarian ${stamp}`) }).getByText(roleName)).toBeVisible();

      // As that person: only Books and Links, and Books is view only.
      const context = await browser.newContext();
      const member = await context.newPage();
      await signIn(member, email);
      await member.goto("/admin");
      await expect(member).toHaveURL(/\/admin\/books$/);
      const nav = member.getByRole("navigation", { name: "Admin" });
      await expect(nav.getByRole("link", { name: "Books", exact: true })).toBeVisible();
      await expect(nav.getByRole("link", { name: "Links", exact: true })).toBeVisible();
      for (const hidden of ["Overview", "Courses", "Agents", "Groups", "Team", "Roles", "Reports", "Offers"]) {
        await expect(nav.getByRole("link", { name: hidden, exact: true })).toHaveCount(0);
      }
      await expect(member.getByText("Your role can view this page but not change it.")).toBeVisible();
      await expect(member.getByRole("link", { name: "New book" })).toHaveCount(0);
      await expect(member.getByRole("button", { name: "Drag to reorder" })).toHaveCount(0);

      await member.goto("/admin/books/new");
      await expect(member).toHaveURL(/\/admin\/books$/);
      await member.goto("/admin/courses");
      await expect(member).toHaveURL(/\/admin\/books$/);
      await member.goto("/admin/roles");
      await expect(member).toHaveURL(/\/admin\/books$/);
      expect((await member.request.get("/api/admin/export?type=agents")).status()).toBe(403);

      // A book opens with its fields switched off and no way to save or delete.
      await member.goto("/admin/books");
      await member.getByRole("link", { name: /Costa Rica Golf Magazine/ }).click();
      await expect(member.getByLabel("Title")).toBeDisabled();
      await expect(member.getByRole("button", { name: "More", exact: true })).toHaveCount(0);

      // Links: edit yes, add and delete no.
      await member.goto("/admin/links");
      await expect(member.getByRole("button", { name: /^Edit / }).first()).toBeVisible();
      await expect(member.getByRole("button", { name: "New link" })).toBeHidden();
      await expect(member.getByRole("button", { name: /^More: / })).toHaveCount(0);
      await context.close();

      // Back to Travel agent: the role is free again and can be deleted.
      await page.goto(`/admin/agents/${userId}`);
      await openFold(page, "What they can do");
      await page.getByLabel("Role").selectOption("agent");
      await expect(page.getByText("Role updated")).toBeVisible();
      await page.goto(roleUrl);
      await deleteFromMore(page, "Delete this role");
      await expect(page).toHaveURL(/\/admin\/roles$/);
      await expect(page.getByRole("link", { name: roleName })).toHaveCount(0);
    } finally {
      await service.auth.admin.deleteUser(userId);
      await service.from("hub_roles").delete().eq("name", roleName);
    }
  });
});

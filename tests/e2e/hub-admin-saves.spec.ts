import path from "node:path";
import { HeadObjectCommand } from "@aws-sdk/client-s3";
import { expect, test, type Page } from "@playwright/test";
import { adminClient, storageClient } from "./admin-client";
import { createTestCourse } from "./course-fixture";
import { deleteFromMore, fromMore, openFold, signIn } from "./helpers";

/**
 * What an Admin screen does when a save cannot simply go through: somebody else saved first, a
 * file is still going up, the connection dropped. On rows this file makes and removes.
 */
const tag = `${Date.now()}`;
const db = adminClient();
const bar = (page: Page) => page.locator("[data-save-bar]");
const offers: string[] = [];

test.beforeEach(({ page }) => signIn(page, "admin@travelxm.test"));
test.afterAll(async () => {
  if (offers.length) await db.from("hub_offers").delete().in("id", offers);
  await db.from("groups").delete().eq("name", `E2E saves ${tag}`);
});

async function offer() {
  const { data, error } = await db
    .from("hub_offers")
    .insert({ slug: `e2e-saves-${offers.length}-${tag}`, title: `E2E saves ${offers.length} ${tag}`, excerpt: "Before.", status: "draft", sort_order: 900 })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  offers.push(data.id);
  return { id: data.id as string, href: `/admin/offers/${data.id}` };
}
const excerptOf = async (id: string) => (await db.from("hub_offers").select("excerpt").eq("id", id).single()).data?.excerpt;
/** Every save of this page fails on the way, as when the connection drops. */
const cutTheLine = (page: Page) => page.route("**/admin/**", (route) => (route.request().method() === "POST" ? route.abort("internetdisconnected") : route.continue()));

test("a form left open in one tab does not write over what was saved in another", async ({ page, context }) => {
  const o = await offer();
  await page.goto(o.href);
  const second = await context.newPage();
  await second.goto(o.href);

  // The same person saves twice in a row: that is never refused.
  for (const text of ["First tab.", "First tab, again."]) {
    await page.getByLabel("Short description").fill(text);
    await page.getByRole("button", { name: "Save offer" }).click();
    await expect(bar(page)).toContainText("All saved");
    await expect.poll(() => excerptOf(o.id)).toBe(text);
  }

  await second.getByLabel("Short description").fill("Second tab.");
  await second.getByRole("button", { name: "Save offer" }).click();
  const asks = second.getByRole("alertdialog", { name: "Someone else changed this" });
  await expect(asks).toContainText("Your changes are not saved.");
  await asks.getByRole("button", { name: "Stay here" }).click();
  await expect(second.getByLabel("Short description")).toHaveValue("Second tab.");
  expect(await excerptOf(o.id)).toBe("First tab, again.");

  // Reload does not ask a second time, and the form then holds the newest version.
  await second.getByRole("button", { name: "Save offer" }).click();
  await asks.getByRole("button", { name: "Reload" }).click();
  await expect(second.getByLabel("Short description")).toHaveValue("First tab, again.");

  // Deleted meanwhile.
  await db.from("hub_offers").delete().eq("id", o.id);
  await second.getByLabel("Short description").fill("Too late.");
  await second.getByRole("button", { name: "Save offer" }).click();
  await second.getByRole("alertdialog", { name: "This was deleted" }).getByRole("button", { name: "Leave this page" }).click();
  await expect(second).toHaveURL(/\/admin\/offers$/);
});

test("while a file is going up Save waits, and leaving asks first", async ({ page }) => {
  const o = await offer();
  await page.goto(o.href);
  // The upload never gets its address, so it stays on its way.
  await page.route("**/api/admin/upload", () => {});
  await page.locator('input[type="file"][accept*="image/avif"]').setInputFiles(path.join(process.cwd(), "public/photos/fam-trips/papagayo.jpg"));
  await expect(bar(page)).toContainText("A file is still uploading. You can save when it is done.");
  await expect(page.getByRole("button", { name: "Save offer" })).toBeDisabled();
  await page.locator("aside").getByRole("link", { name: "Home", exact: true }).click();
  await page.getByRole("alertdialog", { name: "A file is still uploading" }).getByRole("button", { name: "Stay here" }).click();
  await expect(page).toHaveURL(new RegExp(o.href));
});

test("when the connection drops, the page and what was typed stay", async ({ page }) => {
  const o = await offer();
  await page.goto(o.href);
  // Typing in the first instant, before the page answers, would mix the new text with the old.
  await page.waitForLoadState("networkidle");
  await cutTheLine(page);
  await page.getByLabel("Short description").fill("Typed on a bad line.");
  await page.getByRole("button", { name: "Save offer" }).click();
  await expect(bar(page).getByRole("alert")).toContainText("We could not reach the Hub.");
  await expect(page.getByLabel("Short description")).toHaveValue("Typed on a bad line.");
  await page.unroute("**/admin/**");
  await page.getByRole("button", { name: "Save offer" }).click();
  await expect(bar(page)).toContainText("All saved");
  expect(await excerptOf(o.id)).toBe("Typed on a bad line.");
});

test("an order that was not saved goes back, and deleting the course takes its video from storage", async ({ page }) => {
  const course = await createTestCourse();
  try {
    await page.goto(`/admin/courses/${course.id}?tab=structure`);
    const lessons = page.locator('a[href^="/admin/lessons/"]');
    await expect(lessons.first()).toContainText("E2E short video");
    const moveFirstDown = async () => {
      // The first handle is the module's own.
      await page.getByRole("button", { name: "Drag to reorder" }).nth(1).focus();
      await page.keyboard.press("Space");
      await page.waitForTimeout(300);
      await page.keyboard.press("ArrowDown");
      await page.waitForTimeout(300);
      await page.keyboard.press("Space");
    };
    await cutTheLine(page);
    await moveFirstDown();
    await expect(page.getByText("Order not saved. The list is back as it was.")).toBeVisible();
    await expect(lessons.first()).toContainText("E2E short video");
    await page.unroute("**/admin/**");
    await moveFirstDown();
    await expect.poll(async () => (await db.from("lessons").select("sort_order").eq("id", course.videoLessonId).single()).data?.sort_order).toBe(1);

    const { data: lesson } = await db.from("lessons").select("video_key").eq("id", course.videoLessonId).single();
    const { client, buckets } = storageClient();
    const stored = () => client.send(new HeadObjectCommand({ Bucket: buckets.private, Key: lesson!.video_key! })).then(() => true, () => false);
    expect(await stored()).toBe(true);
    await fromMore(page, "Delete this course");
    await expect(page.getByRole("alertdialog")).toContainText("its files (videos, PDFs and pictures)");
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
    await deleteFromMore(page, "Delete this course");
    await expect(page).toHaveURL(/\/admin\/courses$/);
    expect(await stored()).toBe(false);
  } finally {
    await course.remove();
  }
});

test("a group: the invite link follows the code, and only new members count as added", async ({ page }) => {
  const { data: group, error } = await db.from("groups").insert({ name: `E2E saves ${tag}`, join_code: `E2EA${tag}` }).select("id").single();
  if (error) throw new Error(error.message);
  await page.goto(`/admin/groups/${group.id}`);
  await openFold(page);
  await page.getByLabel("Invite code").fill(`E2EB${tag}`);
  await page.getByRole("button", { name: "Save group" }).click();
  await expect(page.locator("main code")).toContainText(`/join/E2EB${tag}`);

  const add = async () => {
    await page.getByLabel("Add agents by email").fill("agent@travelxm.test");
    await page.getByRole("button", { name: "Add to group" }).click();
  };
  await add();
  await expect(page.getByText("1 agent added")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Members (1)" })).toBeVisible();
  await add();
  await expect(page.getByText("Nobody new was added")).toBeVisible();
  await expect(page.getByText("1 was in the group already.")).toBeVisible();
});

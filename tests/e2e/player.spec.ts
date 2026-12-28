import { expect, test } from "@playwright/test";
import { adminClient } from "./admin-client";
import { createTestCourse } from "./course-fixture";
import { signIn } from "./helpers";
import { courses } from "../../scripts/seed-content.mts";

const first = courses[0];

test("the lesson video takes the screen and the course content opens from a button", async ({ page }) => {
  await signIn(page, "agent@travelxm.test");
  await page.goto(`/courses/${first.slug}`);
  const start = page.locator('a[href^="/learn/"]').first();
  await page.goto((await start.getAttribute("href"))!);

  // Closed on arrival, so nothing sits beside the video.
  const dialog = page.getByRole("dialog", { name: "Course content" });
  await expect(dialog).toHaveCount(0);

  const video = page.getByRole("region", { name: /Video player/ });
  await expect(video).toBeVisible();
  const box = (await video.boundingBox())!;
  const viewport = page.viewportSize()!;
  // Fills the width, or the height left under the top bar, whichever runs out first.
  const fullWidth = box.width >= viewport.width - 1;
  const fullHeight = Math.round(box.height) >= viewport.height - 64 - 1;
  expect(fullWidth || fullHeight).toBe(true);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);

  await page.getByRole("button", { name: "Course content" }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("link", { name: /^Quiz/ })).toBeVisible();

  // Choosing a lesson closes the panel and goes there.
  await dialog.getByRole("link", { name: /^Quiz/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Quiz" })).toBeVisible();
});

test("a course shows one main action at every size", async ({ page }) => {
  await signIn(page, "agent@travelxm.test");
  await page.goto(`/courses/${first.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: first.title })).toBeVisible();
  const main = page.locator('main a[href^="/learn/"]').filter({ hasText: /Continue|Start|Review/ });
  await expect(main.locator("visible=true")).toHaveCount(1);
});

test("a lesson with a video link plays in the same big frame and is completed by hand", async ({ page }) => {
  const db = adminClient();
  const slug = `e2e-embed-${Date.now()}`;
  const { data: course, error } = await db.from("courses").insert({ slug, title: "E2E embed course", status: "published" }).select("id").single();
  expect(error).toBeNull();
  try {
    const { data: mod } = await db.from("modules").insert({ course_id: course!.id, title: "Module", sort_order: 0 }).select("id").single();
    const { data: lesson } = await db
      .from("lessons")
      .insert({ course_id: course!.id, module_id: mod!.id, title: "Embedded talk", type: "video", sort_order: 0, external_url: "https://fast.wistia.net/embed/iframe/e2e" })
      .select("id")
      .single();

    await signIn(page, "agent@travelxm.test");
    await page.goto(`/learn/${slug}/${lesson!.id}`);
    await expect(page.getByTitle("Embedded talk")).toHaveAttribute("src", /wistia/);
    await page.getByRole("button", { name: /Mark as complete/ }).click();
    await expect(page.locator("main").getByText("Lesson complete")).toBeVisible();
  } finally {
    await db.from("courses").delete().eq("id", course!.id);
  }
});

test("only what was played counts, and the page says when it is not being saved", async ({ page }) => {
  const course = await createTestCourse();
  try {
    await signIn(page, "agent@travelxm.test");
    await page.goto(`/learn/${course.slug}/${course.videoLessonId}`);
    const video = page.locator("video");
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.duration)).toBeGreaterThan(15);

    // Jumping to the last seconds and letting it end is not watching it.
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/progress") && r.request().method() === "POST");
    await video.evaluate(async (v: HTMLVideoElement) => {
      v.muted = true;
      v.currentTime = v.duration - 2;
      await v.play();
    });
    await saved;
    await expect(page.getByRole("button", { name: "Replay" })).toBeVisible();
    await expect(page.getByText(/watch 90% to complete/)).toBeVisible();

    // Two sends in a row that fail bring the warning; the next one that works takes it away.
    const warning = page.getByText("Your progress is not being saved");
    await page.route("**/api/progress", (route) => route.abort("internetdisconnected"));
    for (let i = 0; i < 2; i++) {
      const failed = page.waitForEvent("requestfailed", (r) => r.url().endsWith("/api/progress"));
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await failed;
    }
    await expect(warning).toBeVisible();
    await page.unroute("**/api/progress");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(warning).toHaveCount(0);
  } finally {
    await course.remove();
  }
});

test("a quiz with no questions says so", async ({ page }) => {
  const course = await createTestCourse();
  try {
    const db = adminClient();
    const { data: quiz } = await db.from("quizzes").select("id").eq("lesson_id", course.quizLessonId).single();
    await db.from("quiz_questions").delete().eq("quiz_id", quiz!.id);
    await signIn(page, "agent@travelxm.test");
    await page.goto(`/learn/${course.slug}/${course.quizLessonId}`);
    await expect(page.getByText("This quiz has no questions yet.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Start quiz" })).toHaveCount(0);
  } finally {
    await course.remove();
  }
});

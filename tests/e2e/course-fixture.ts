import { readFileSync } from "node:fs";
import path from "node:path";
import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { expect, type Page } from "@playwright/test";
import { adminClient, storageClient } from "./admin-client";

/**
 * A small course a test owns: one 20-second video and a three-question quiz with
 * the questions shuffled, like the real masterclasses. Tests that watch a video or
 * answer a quiz use this instead of whatever catalog the database holds (the
 * seeded demo, or the imported masterclasses with half-hour videos), and remove
 * it when they finish.
 */
export const QUIZ = [
  { prompt: "E2E: which coast has the turtle nesting beaches of Tortuguero?", options: ["The Caribbean coast", "The Pacific coast", "Neither coast"], correct: 0 },
  { prompt: "E2E: what is the capital of Costa Rica?", options: ["Liberia", "San José", "Limón", "Cartago"], correct: 1 },
  { prompt: "E2E: which months are the green season?", options: ["December to April", "Only February", "May to November"], correct: 2 },
] as const;

export type TestCourse = {
  id: string;
  slug: string;
  title: string;
  category: { name: string; slug: string } | null;
  videoLessonId: string;
  quizLessonId: string;
  remove: () => Promise<void>;
};

export async function createTestCourse(opts: { category?: string } = {}): Promise<TestCourse> {
  const db = adminClient();
  const { client, buckets } = storageClient();
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e4)}`;
  const slug = `e2e-course-${stamp}`;
  const title = `E2E short course ${stamp}`;
  const videoKey = `videos/e2e/${slug}.mp4`;
  const must = <T>(r: { data: T; error: unknown }, what: string): NonNullable<T> => {
    if (r.error || r.data == null) throw new Error(`${what}: ${JSON.stringify(r.error)}`);
    return r.data;
  };

  await client.send(
    new PutObjectCommand({ Bucket: buckets.private, Key: videoKey, Body: readFileSync(path.join("tests", "e2e", "fixtures", "short-lesson.mp4")), ContentType: "video/mp4" }),
  );
  let categoryRow: { id: string; name: string; slug: string } | null = null;
  let courseId: string | null = null;
  const remove = async () => {
    if (courseId) await db.from("courses").delete().eq("id", courseId);
    if (categoryRow) await db.from("categories").delete().eq("id", categoryRow.id);
    await client.send(new DeleteObjectCommand({ Bucket: buckets.private, Key: videoKey })).catch(() => {});
  };
  try {
    if (opts.category) {
      categoryRow = must(
        await db.from("categories").insert({ name: `${opts.category} ${stamp}`, slug: `e2e-category-${stamp}`, is_destination: true, sort_order: 99 }).select("id, name, slug").single(),
        "category",
      );
    }
    const course = must(
      await db
        .from("courses")
        .insert({ slug, title, subtitle: "Made by the e2e suite.", description: "A short course the tests make and remove.", status: "published", visibility: "public", category_id: categoryRow?.id ?? null, sort_order: 999, published_at: new Date().toISOString() })
        .select("id")
        .single(),
      "course",
    );
    courseId = course.id;
    const mod = must(await db.from("modules").insert({ course_id: course.id, title: "The only module", sort_order: 0 }).select("id").single(), "module");
    const video = must(
      await db.from("lessons").insert({ module_id: mod.id, course_id: course.id, title: "E2E short video", type: "video", sort_order: 0, duration_seconds: 20, video_key: videoKey, required_completion_pct: 90 }).select("id").single(),
      "video lesson",
    );
    const quizLesson = must(await db.from("lessons").insert({ module_id: mod.id, course_id: course.id, title: "Quiz", type: "quiz", sort_order: 1 }).select("id").single(), "quiz lesson");
    const quiz = must(await db.from("quizzes").insert({ lesson_id: quizLesson.id, passing_score: 80, shuffle_questions: true }).select("id").single(), "quiz");
    const letters = "abcdefgh";
    must(
      await db
        .from("quiz_questions")
        .insert(QUIZ.map((q, i) => ({ quiz_id: quiz.id, prompt: q.prompt, type: "single", options: q.options.map((text, oi) => ({ id: letters[oi], text })), correct: [letters[q.correct]], sort_order: i })))
        .select("id"),
      "questions",
    );
    return { id: course.id, slug, title, category: categoryRow ? { name: categoryRow.name, slug: categoryRow.slug } : null, videoLessonId: video.id, quizLessonId: quizLesson.id, remove };
  } catch (e) {
    await remove();
    throw e;
  }
}

/**
 * Answers the quiz on screen, whatever order the questions arrive in: reads each
 * question, finds it in QUIZ and picks its right answer (or a wrong one).
 */
export async function answerQuiz(page: Page, how: "right" | "wrong") {
  for (let i = 0; i < QUIZ.length; i++) {
    await expect(page.getByText(`Question ${i + 1} of ${QUIZ.length}`)).toBeVisible();
    const prompt = (await page.locator("fieldset legend").innerText()).trim();
    const q = QUIZ.find((x) => x.prompt === prompt);
    if (!q) throw new Error(`The quiz showed a question the test does not know: ${prompt}`);
    const pick = how === "right" ? q.options[q.correct] : q.options[(q.correct + 1) % q.options.length];
    await page.getByRole("radio").filter({ has: page.getByText(pick, { exact: true }) }).click();
    await page.getByRole("button", { name: i === QUIZ.length - 1 ? "Submit answers" : "Next", exact: true }).click();
  }
}

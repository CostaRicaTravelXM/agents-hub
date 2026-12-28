import type { Enums, Tables } from "@/lib/database.types";

export type LessonType = Enums<"lesson_type">;
export type ProgressStatus = Enums<"progress_status">;

export const LESSON_TYPE_LABEL: Record<LessonType, string> = {
  video: "Video",
  pdf: "PDF",
  document: "Document",
  link: "External link",
  reading: "Reading",
  quiz: "Quiz",
};

export type OutlineLesson = Pick<
  Tables<"lessons">,
  "id" | "title" | "type" | "duration_seconds" | "sort_order" | "is_required" | "summary" | "module_id"
> & { status: ProgressStatus; watch_pct: number };

export type OutlineModule = Pick<Tables<"modules">, "id" | "title" | "description" | "sort_order"> & {
  unlocked: boolean;
  completed: boolean;
  missing: { id: string; title: string }[];
  lessons: OutlineLesson[];
};

/** Lessons across modules in syllabus order. */
export function flattenLessons(modules: OutlineModule[]): (OutlineLesson & { moduleIndex: number; locked: boolean })[] {
  return modules.flatMap((m, moduleIndex) => m.lessons.map((l) => ({ ...l, moduleIndex, locked: !m.unlocked })));
}

/** The lesson a learner should open next: the first incomplete lesson in an unlocked module. */
export function nextLesson(modules: OutlineModule[], lastLessonId?: string | null) {
  const all = flattenLessons(modules);
  const firstOpen = all.find((l) => !l.locked && l.status !== "completed");
  if (firstOpen) return firstOpen;
  if (lastLessonId) return all.find((l) => l.id === lastLessonId) ?? all[0];
  return all[0];
}

export function lessonHref(courseSlug: string, lessonId: string) {
  return `/learn/${courseSlug}/${lessonId}`;
}

const DAY_MS = 86_400_000;

/**
 * Minutes studied in each of the last eight weeks, Monday to Sunday, oldest
 * first. Days are plain dates (YYYY-MM-DD) and `today` is Costa Rica's, so the
 * time zone of the server never moves a day into another week.
 */
export function learningWeeks(time: { day: string; seconds: number }[], today: string) {
  const now = new Date(`${today}T00:00:00Z`);
  const monday = now.getTime() - ((now.getUTCDay() + 6) % 7) * DAY_MS;
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return Array.from({ length: 8 }, (_, i) => {
    const start = day(monday - (7 - i) * 7 * DAY_MS);
    const end = day(monday - (6 - i) * 7 * DAY_MS);
    const seconds = time.filter((t) => t.day >= start && t.day < end).reduce((s, t) => s + t.seconds, 0);
    return { start, minutes: Math.round(seconds / 60) };
  });
}

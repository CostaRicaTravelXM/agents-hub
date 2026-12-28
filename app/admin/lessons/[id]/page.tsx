import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Eye } from "lucide-react";
import { can, requirePermission } from "@/lib/auth";
import { ViewOnly } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { LESSON_TYPE_LABEL } from "@/lib/course";
import { AdminHeader } from "@/components/admin/ui";
import { deleteLesson } from "@/app/actions/admin";
import { MoreMenu } from "@/components/admin/editor";
import { LessonEditor, type LessonQuiz } from "@/components/admin/lesson-editor";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Edit lesson" };

export default async function LessonEditPage({ params }: PageProps<"/admin/lessons/[id]">) {
  const viewer = await requirePermission("courses");
  const { id } = await params;
  const supabase = await createClient();
  const { data: lesson } = await supabase
    .from("lessons")
    .select("*, module:modules(id, title), course:courses(id, title, slug)")
    .eq("id", id)
    .maybeSingle();
  if (!lesson || !lesson.course || !lesson.module) notFound();

  let quiz: LessonQuiz | null = null;
  if (lesson.type === "quiz") {
    const { data } = await supabase
      .from("quizzes")
      .select("passing_score, max_attempts, shuffle_questions, quiz_questions(id, prompt, type, options, correct, explanation, sort_order)")
      .eq("lesson_id", lesson.id)
      .maybeSingle();
    quiz = {
      passing_score: data?.passing_score ?? 80,
      max_attempts: data?.max_attempts ?? null,
      shuffle_questions: data?.shuffle_questions ?? false,
      questions: [...(data?.quiz_questions ?? [])]
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((q) => ({
          id: q.id,
          prompt: q.prompt,
          type: q.type,
          options: q.options as { id: string; text: string }[],
          correct: q.correct as string[],
          explanation: q.explanation,
        })),
    };
  }

  const { course, module: mod, ...rest } = lesson;
  return (
    <>
      <AdminHeader
        back={{ href: `/admin/courses/${course.id}?tab=structure`, label: `${course.title} · ${mod.title}` }}
        description={`${LESSON_TYPE_LABEL[lesson.type]} lesson`}
        title={lesson.title}
        actions={
          <>
            <Button asChild variant="secondary">
              <Link href={`/learn/${course.slug}/${lesson.id}`} target="_blank">
                <Eye aria-hidden /> View as agent
              </Link>
            </Button>
            <MoreMenu
              remove={{
                run: deleteLesson.bind(null, lesson.id),
                label: "Delete this lesson",
                title: `Delete “${lesson.title}”?`,
                body: "The lesson, its files and every advisor’s progress on it are deleted. They cannot be recovered.",
                after: `/admin/courses/${course.id}?tab=structure`,
                allowed: can(viewer, "courses", "create") || can(viewer, "courses", "update"),
              }}
            />
          </>
        }
      />
      <ViewOnly>
        <LessonEditor lesson={rest} quiz={quiz} courseId={course.id} />
      </ViewOnly>
    </>
  );
}

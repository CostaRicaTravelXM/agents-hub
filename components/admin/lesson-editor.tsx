"use client";

import { useState } from "react";
import { saveQuiz, updateLesson } from "@/app/actions/admin";
import { Editor, MoreOptions } from "@/components/admin/editor";
import { PhotoField, SwitchLine } from "@/components/admin/hub-form-bits";
import { QuizQuestions, blankQuestion, isUntouched, type EditorQuestion } from "@/components/admin/quiz-editor";
import { RichTextEditor } from "@/components/admin/rich-text-editor";
import { Uploader } from "@/components/admin/uploader";
import { Field, Input, Textarea } from "@/components/ui/form";
import { keepPage } from "@/lib/keep-page";
import { formatClock } from "@/lib/utils";
import type { Tables } from "@/lib/database.types";

type Lesson = Tables<"lessons">;
export type LessonQuiz = { passing_score: number; max_attempts: number | null; shuffle_questions: boolean; questions: EditorQuestion[] };

/** The ids of the fields on this screen, for the names the server answers with. */
const FIELD: Record<string, string> = {
  title: "l-title",
  summary: "l-summary",
  external_url: "l-url",
  duration_seconds: "l-min",
  required_completion_pct: "l-pct",
  passing_score: "q-pass",
  max_attempts: "q-att",
};

export function LessonEditor({ lesson, quiz, courseId }: { lesson: Lesson; quiz: LessonQuiz | null; courseId: string }) {
  const [title, setTitle] = useState(lesson.title);
  const [summary, setSummary] = useState(lesson.summary ?? "");
  const [duration, setDuration] = useState(lesson.duration_seconds ? String(Math.round(lesson.duration_seconds / 60)) : "");
  const [durationSeconds, setDurationSeconds] = useState<number | null>(lesson.duration_seconds);
  const [video, setVideo] = useState<{ key: string; name: string; size?: number } | null>(lesson.video_key ? { key: lesson.video_key, name: lesson.video_key.split("/").pop()! } : null);
  const [poster, setPoster] = useState<string | null>(lesson.poster_key);
  const [file, setFile] = useState<{ key: string; name: string; size: number | null; type: string | null } | null>(
    lesson.file_key ? { key: lesson.file_key, name: lesson.file_name ?? "Document", size: lesson.file_size, type: lesson.file_mime } : null,
  );
  const [url, setUrl] = useState(lesson.external_url ?? "");
  const [body, setBody] = useState<unknown>(lesson.body);
  const [requiredPct, setRequiredPct] = useState(String(lesson.required_completion_pct));
  const [isRequired, setIsRequired] = useState(lesson.is_required);
  const [passing, setPassing] = useState(String(quiz?.passing_score ?? 80));
  const [attempts, setAttempts] = useState(quiz?.max_attempts ? String(quiz.max_attempts) : "");
  const [shuffle, setShuffle] = useState(quiz?.shuffle_questions ?? false);
  const [questions, setQuestions] = useState<EditorQuestion[]>(quiz?.questions.length ? quiz.questions : [blankQuestion()]);

  const t = lesson.type;
  const isFile = t === "pdf" || t === "document";

  return (
    <Editor
      values={{
        lesson: {
          title,
          summary,
          duration_seconds: t === "video" ? durationSeconds : duration ? Number(duration) * 60 : null,
          video_key: t === "video" ? (video?.key ?? null) : null,
          poster_key: t === "video" ? poster : null,
          file_key: isFile ? (file?.key ?? null) : null,
          file_name: isFile ? (file?.name ?? null) : null,
          file_size: isFile ? (file?.size ?? null) : null,
          file_mime: isFile ? (file?.type ?? null) : null,
          external_url: t === "link" || t === "video" ? url : null,
          body: t === "reading" ? body : null,
          required_completion_pct: Number(requiredPct) || 90,
          is_required: isRequired,
        },
        quiz: quiz
          ? {
              passing_score: Number(passing),
              max_attempts: attempts ? Number(attempts) : null,
              shuffle_questions: shuffle,
              // The empty first question a new quiz opens with is not an answer yet.
              questions: questions.every(isUntouched) ? [] : questions.map((q) => ({ ...q, options: q.options.filter((o) => o.text.trim()) })),
            }
          : null,
      }}
      openedAt={lesson.updated_at}
      save={async (v, openedAt) => {
        const r = await updateLesson(lesson.id, v.lesson, openedAt);
        // Also when the questions are refused, or do not arrive: the lesson itself is saved, and the next try starts from there.
        return r.ok && v.quiz ? { ...(await keepPage(saveQuiz)(lesson.id, v.quiz)), updatedAt: r.updatedAt } : r;
      }}
      saveLabel="Save lesson"
      done="Lesson saved"
      idOf={(name) => (name.startsWith("questions.") ? `qp-${name.split(".")[1]}` : (FIELD[name] ?? name))}
      className="max-w-4xl space-y-6 rounded-lg bg-card p-5 shadow-card md:p-8"
    >
      <Field label="Lesson title" htmlFor="l-title">
        <Input id="l-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} required />
      </Field>

      {t === "video" ? (
        <>
          <Uploader
            kind="video"
            scope={courseId.slice(0, 8)}
            label="Video file"
            hint="MP4, up to 5 GB."
            current={video ? { name: video.name, size: video.size } : null}
            onUploaded={(u) => {
              setVideo({ key: u.key, name: u.name, size: u.size });
              if (u.durationSeconds) setDurationSeconds(u.durationSeconds);
            }}
            onClear={() => setVideo(null)}
          />
          <Field
            label="Or a link to the video"
            htmlFor="l-url"
            optional
            hint={durationSeconds ? `Length: ${formatClock(durationSeconds)}` : undefined}
            help={
              <ul className="list-disc space-y-1.5 pl-5">
                <li>Paste a Google Drive or Wistia link instead of uploading.</li>
                <li>A Drive file must be shared as “Anyone with the link”.</li>
                <li>With both, advisors see the uploaded video.</li>
              </ul>
            }
          >
            <Input id="l-url" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
          </Field>
        </>
      ) : null}

      {isFile ? (
        <Uploader
          kind="document"
          scope={courseId.slice(0, 8)}
          label={t === "pdf" ? "PDF file" : "Document"}
          hint={t === "pdf" ? "Advisors read it inside the lesson and can download it." : "Word, PowerPoint, Excel or PDF. Advisors download it."}
          current={file ? { name: file.name, size: file.size } : null}
          onUploaded={(u) => setFile({ key: u.key, name: u.name, size: u.size, type: u.type })}
          onClear={() => setFile(null)}
        />
      ) : null}

      {t === "link" ? (
        <Field label="Link" htmlFor="l-url" hint="Opens in a new tab. The lesson is done when the advisor says they read it.">
          <Input id="l-url" type="url" inputMode="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
        </Field>
      ) : null}

      {t === "reading" ? <RichTextEditor value={body} onChange={setBody} label="Lesson content" /> : null}

      {quiz ? (
        <>
          <Field label="Passing score (%)" htmlFor="q-pass" hint="The lesson is done when the advisor reaches it." className="max-w-[320px]">
            <Input id="q-pass" type="number" min={1} max={100} required value={passing} onChange={(e) => setPassing(e.target.value)} />
          </Field>
          <QuizQuestions questions={questions} onChange={setQuestions} />
        </>
      ) : null}

      <MoreOptions
        inside={{
          Summary: Boolean(summary),
          ...(t === "video" ? { "Picture before the video": Boolean(poster), "How much to watch": requiredPct !== "90" } : quiz ? { "Limit of attempts": Boolean(attempts), "Mixed order": shuffle } : { Minutes: Boolean(duration) }),
          "Required lesson": isRequired,
        }}
      >
        <Field label="Summary" htmlFor="l-summary" optional hint="One or two sentences under the title.">
          <Textarea id="l-summary" rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={400} />
        </Field>
        {t === "video" ? (
          <>
            <div className="max-w-[340px]">
              <PhotoField value={poster} onChange={setPoster} scope="posters" label="Picture before the video" hint="Wide JPG or WebP." slotLabel="Picture" ratio="16/9" />
            </div>
            <Field label="How much they must watch (%)" htmlFor="l-pct" hint="Only what was really played counts, not what was skipped.">
              <Input id="l-pct" type="number" min={1} max={100} value={requiredPct} onChange={(e) => setRequiredPct(e.target.value)} className="max-w-[160px]" />
            </Field>
          </>
        ) : quiz ? (
          <>
            <Field label="Attempts allowed" htmlFor="q-att" optional hint="Empty: as many as they want.">
              <Input id="q-att" type="number" min={1} max={50} value={attempts} onChange={(e) => setAttempts(e.target.value)} className="max-w-[160px]" />
            </Field>
            <SwitchLine label="Shuffle questions" hint="Each advisor gets them in a different order." checked={shuffle} onChange={setShuffle} />
          </>
        ) : (
          <Field label="Estimated minutes" htmlFor="l-min" optional>
            <Input id="l-min" type="number" min={0} max={1440} value={duration} onChange={(e) => setDuration(e.target.value)} className="max-w-[160px]" />
          </Field>
        )}
        <SwitchLine label="Required lesson" hint="It counts to finish the course and to open the next module." checked={isRequired} onChange={setIsRequired} />
      </MoreOptions>
    </Editor>
  );
}

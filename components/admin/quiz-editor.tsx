"use client";

import { ArrowDown, ArrowUp, Check, Plus, Trash2 } from "lucide-react";
import { Fold, MoreMenu } from "@/components/admin/editor";
import { Button, IconButton } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/form";
import { MenuItem } from "@/components/ui/overlay";
import { cn } from "@/lib/utils";

type QType = "single" | "multiple" | "true_false";
type Option = { id: string; text: string };
export type EditorQuestion = { id: string; /** Added here and not opened from the database: its fold starts open. */ isNew?: boolean; prompt: string; type: QType; options: Option[]; correct: string[]; explanation: string | null };

const LETTERS = "abcdefgh";
export const blankQuestion = (): EditorQuestion => ({
  id: crypto.randomUUID(),
  isNew: true,
  prompt: "",
  type: "single",
  options: [
    { id: "a", text: "" },
    { id: "b", text: "" },
    { id: "c", text: "" },
  ],
  correct: [],
  explanation: "",
});

/** Nothing was written in it yet. */
export const isUntouched = (q: EditorQuestion) => q.isNew && !q.prompt.trim() && !q.correct.length && !q.explanation?.trim() && q.options.every((o) => !o.text.trim());

/** The questions of a quiz lesson. The lesson's own Save saves them. */
export function QuizQuestions({ questions, onChange }: { questions: EditorQuestion[]; onChange: (next: EditorQuestion[]) => void }) {
  const update = (i: number, patch: Partial<EditorQuestion>) => onChange(questions.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...questions];
    const [q] = next.splice(i, 1);
    next.splice(i + d, 0, q);
    onChange(next);
  };

  const setType = (i: number, type: QType) => {
    const q = questions[i];
    if (type === "true_false")
      return update(i, { type, options: [{ id: "a", text: "True" }, { id: "b", text: "False" }], correct: q.correct.filter((c) => c === "a" || c === "b").slice(0, 1) });
    update(i, { type, correct: type === "single" ? q.correct.slice(0, 1) : q.correct });
  };

  const toggleCorrect = (i: number, id: string) => {
    const q = questions[i];
    if (q.type === "multiple") update(i, { correct: q.correct.includes(id) ? q.correct.filter((c) => c !== id) : [...q.correct, id] });
    else update(i, { correct: [id] });
  };

  return (
    <section aria-label="Questions" className="space-y-4">
      <ol className="space-y-3">
        {questions.map((q, i) => (
          <li key={q.id}>
            <Fold label={<h2>Question {i + 1}</h2>} note={q.prompt || "Not written yet"} open={Boolean(q.isNew)}>
              <div className="flex flex-wrap items-center gap-2">
                <NativeSelect aria-label={`Question ${i + 1} type`} value={q.type} onChange={(e) => setType(i, e.target.value as QType)} className="h-11 w-60">
                  <option value="single">One correct answer</option>
                  <option value="multiple">Several correct answers</option>
                  <option value="true_false">True or false</option>
                </NativeSelect>
                <MoreMenu name={`Question ${i + 1}`}>
                  <MenuItem disabled={i === 0} onSelect={() => move(i, -1)}>
                    <ArrowUp aria-hidden /> Move up
                  </MenuItem>
                  <MenuItem disabled={i === questions.length - 1} onSelect={() => move(i, 1)}>
                    <ArrowDown aria-hidden /> Move down
                  </MenuItem>
                  <MenuItem onSelect={() => onChange(questions.filter((_, j) => j !== i))}>
                    <Trash2 aria-hidden /> Remove this question
                  </MenuItem>
                </MoreMenu>
              </div>
              <Field label="Question" htmlFor={`qp-${i}`}>
                <Textarea id={`qp-${i}`} rows={2} value={q.prompt} onChange={(e) => update(i, { prompt: e.target.value })} />
              </Field>
              <fieldset>
                <legend className="mb-2 font-ui text-[15px] font-semibold text-ink">
                  Answers <span className="font-normal text-muted">· press the letter of the right {q.type === "multiple" ? "ones" : "one"}</span>
                </legend>
                <div className="space-y-2">
                  {q.options.map((o, oi) => {
                    const correct = q.correct.includes(o.id);
                    return (
                      <div key={o.id} className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleCorrect(i, o.id)}
                          aria-pressed={correct}
                          aria-label={`Mark answer ${oi + 1} as correct`}
                          className={cn(
                            "grid size-11 shrink-0 place-items-center border-2 transition-colors duration-120",
                            q.type === "multiple" ? "rounded-md" : "rounded-pill",
                            correct ? "border-olive bg-olive text-white" : "border-line text-muted hover:border-line-strong",
                          )}
                        >
                          {correct ? <Check aria-hidden className="size-4 stroke-[3]" /> : <span className="font-ui text-[15px] font-semibold uppercase">{o.id}</span>}
                        </button>
                        <Input
                          aria-label={`Answer ${oi + 1}`}
                          value={o.text}
                          disabled={q.type === "true_false"}
                          onChange={(e) => update(i, { options: q.options.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)) })}
                        />
                        {q.type !== "true_false" && q.options.length > 2 ? (
                          <IconButton
                            type="button"
                            aria-label={`Remove answer ${oi + 1}`}
                            onClick={() => update(i, { options: q.options.filter((x) => x.id !== o.id), correct: q.correct.filter((c) => c !== o.id) })}
                          >
                            <Trash2 aria-hidden />
                          </IconButton>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                {q.type !== "true_false" && q.options.length < 8 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="mt-2"
                    onClick={() => {
                      const used = new Set(q.options.map((o) => o.id));
                      const id = [...LETTERS].find((l) => !used.has(l))!;
                      update(i, { options: [...q.options, { id, text: "" }] });
                    }}
                  >
                    <Plus aria-hidden /> Add answer
                  </Button>
                ) : null}
              </fieldset>
              <Field label="Explanation" htmlFor={`qe-${i}`} optional hint="Shown after they answer: why the right answer is right.">
                <Textarea id={`qe-${i}`} rows={2} value={q.explanation ?? ""} onChange={(e) => update(i, { explanation: e.target.value })} />
              </Field>
            </Fold>
          </li>
        ))}
      </ol>

      <Button type="button" variant="secondary" onClick={() => onChange([...questions, blankQuestion()])}>
        <Plus aria-hidden /> Add question
      </Button>
    </section>
  );
}

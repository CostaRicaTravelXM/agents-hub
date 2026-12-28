"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveFaq } from "@/app/actions/faqs-admin";
import { Editor } from "@/components/admin/editor";
import { StatusField, type Status } from "@/components/admin/hub-form-bits";
import { FaqAnswer } from "@/components/hub/faq-answer";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/form";
import type { Tables } from "@/lib/database.types";

type Faq = Tables<"hub_faqs">;

export function FaqForm({ item, categories, defaultCategoryId }: { item?: Faq; categories: { id: string; name: string }[]; defaultCategoryId?: string }) {
  const router = useRouter();
  const [categoryId, setCategoryId] = useState(item?.category_id ?? defaultCategoryId ?? categories[0]?.id ?? "");
  const [question, setQuestion] = useState(item?.question ?? "");
  const [answer, setAnswer] = useState(item?.answer ?? "");
  const [status, setStatus] = useState<Status>(item?.status ?? "draft");

  return (
    <Editor
      values={{ category_id: categoryId, question, answer, status }}
      openedAt={item?.updated_at}
      save={(v, openedAt) => saveFaq(item?.id ?? null, v, openedAt)}
      saveLabel={item ? "Save question" : "Create question"}
      done={item ? "Question saved" : "Question created"}
      onSaved={(data) => !item && data && router.push(`/admin/faqs/${data.id}`)}
      idOf={(name) => (name === "status" ? name : name === "category_id" ? "faq-category" : `faq-${name}`)}
      className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]"
    >
      <div className="space-y-5">
        <Field label="Question" htmlFor="faq-question" hint="The way an advisor or a client would ask it.">
          <Input id="faq-question" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={300} required />
        </Field>
        <Field
          label="Answer"
          htmlFor="faq-answer"
          help={
            <ul className="list-disc space-y-1.5 pl-5">
              <li>An empty line starts a new paragraph.</li>
              <li>A line that starts with a dash and a space (- ) becomes a list.</li>
              <li>A full web address (https://…) becomes a link.</li>
            </ul>
          }
        >
          <Textarea id="faq-answer" rows={10} value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={6000} required />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Category" htmlFor="faq-category">
            <NativeSelect id="faq-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <StatusField value={status} onChange={setStatus} hint="Advisors only see published questions." />
        </div>
      </div>
      <section aria-label="Preview" className="self-start rounded-lg bg-sunken p-5">
        <p className="font-ui text-[15px] font-semibold text-muted">How advisors will see it</p>
        <p className="mt-3 font-ui text-[17px] leading-[1.35] font-semibold text-ink">{question.trim() || "Your question"}</p>
        {answer.trim() ? <FaqAnswer answer={answer} className="mt-3 text-[16px]" /> : <p className="mt-3 text-[16px] text-muted">The answer appears here as you type.</p>}
      </section>
    </Editor>
  );
}

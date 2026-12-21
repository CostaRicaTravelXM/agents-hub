"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteFaq, saveFaq } from "@/app/actions/faqs-admin";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/form";
import { notify } from "@/components/ui/toast";
import { FormFooter, StatusField, type Status } from "@/components/admin/hub-form-bits";
import { FaqAnswer } from "@/components/hub/faq-answer";
import type { Tables } from "@/lib/database.types";

type Faq = Tables<"hub_faqs">;

export function FaqForm({ item, categories, defaultCategoryId }: { item?: Faq; categories: { id: string; name: string }[]; defaultCategoryId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [categoryId, setCategoryId] = useState(item?.category_id ?? defaultCategoryId ?? categories[0]?.id ?? "");
  const [question, setQuestion] = useState(item?.question ?? "");
  const [answer, setAnswer] = useState(item?.answer ?? "");
  const [status, setStatus] = useState<Status>(item?.status ?? "draft");
  const [error, setError] = useState<string | null>(null);

  const submit = () =>
    start(async () => {
      setError(null);
      const r = await saveFaq(item?.id ?? null, { category_id: categoryId, question, answer, status });
      if (!r.ok) {
        setError(r.error);
        return void notify.error("Not saved", { description: r.error });
      }
      notify.success(item ? "Question saved" : "Question created");
      if (!item && r.data) router.push(`/admin/faqs/${r.data.id}`);
    });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]"
      noValidate
    >
      <div className="space-y-5">
        <Field label="Category" htmlFor="faq-category">
          <NativeSelect id="faq-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Question" htmlFor="faq-question" hint="Write it the way an advisor or a client would ask it.">
          <Input id="faq-question" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={300} required />
        </Field>
        <Field label="Answer" htmlFor="faq-answer" hint="Plain text. Leave an empty line between paragraphs. Start a line with a dash and a space (- ) to make a list. A full web address (https://…) becomes a link.">
          <Textarea id="faq-answer" rows={10} value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={6000} required />
        </Field>
        <StatusField value={status} onChange={setStatus} hint="Only published questions are visible to advisors." />
        <FormFooter
          pending={pending}
          saveLabel={item ? "Save question" : "Create question"}
          error={error}
          onDelete={item ? () => deleteFaq(item.id) : undefined}
          deleteTitle={item ? `Delete “${item.question}”?` : undefined}
          deleteBody="Advisors will no longer see it. This cannot be undone."
          afterDelete="/admin/faqs"
        />
      </div>
      <section aria-label="Preview" className="self-start rounded-lg bg-sunken p-5">
        <p className="font-ui text-[14px] font-semibold text-muted">How advisors will see it</p>
        <p className="mt-3 font-ui text-[17px] leading-[1.35] font-semibold text-ink">{question.trim() || "Your question"}</p>
        {answer.trim() ? <FaqAnswer answer={answer} className="mt-3 text-[16px]" /> : <p className="mt-3 text-[16px] text-muted">The answer appears here as you type.</p>}
      </section>
    </form>
  );
}

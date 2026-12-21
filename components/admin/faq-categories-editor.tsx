"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { deleteFaqCategory, moveFaqCategory, saveFaqCategory } from "@/app/actions/faqs-admin";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Confirm, Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";
import { EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { useCan } from "@/components/admin/permissions";
import { rowButton } from "@/components/admin/faq-admin-list";

type Category = { id: string; slug: string; name: string; note: string | null; questions: number };

function CategoryForm({ category, onDone }: { category?: Category; onDone: () => void }) {
  const [name, setName] = useState(category?.name ?? "");
  const [note, setNote] = useState(category?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await saveFaqCategory(category?.id ?? null, { name, note });
          if (!r.ok) {
            setError(r.error);
            return void notify.error("Not saved", { description: r.error });
          }
          notify.success(category ? "Category saved" : "Category added");
          onDone();
        });
      }}
    >
      <Field label="Name" htmlFor="fc-name" hint="Short, such as “Packing” or “Payments”." error={error}>
        <Input id="fc-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
      </Field>
      <Field label="Note above the questions" htmlFor="fc-note" optional hint="A short caution advisors see at the top of this category. A full web address (https://…) becomes a link.">
        <Textarea id="fc-note" rows={4} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      </Field>
      <Button type="submit" loading={pending} disabled={name.trim().length < 2}>
        {category ? "Save category" : "Add category"}
      </Button>
    </form>
  );
}

function Row({ c, first, last }: { c: Category; first: boolean; last: boolean }) {
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const canEdit = useCan("update");
  const canDelete = useCan("delete");
  const move = (dir: "up" | "down") =>
    start(async () => {
      const r = await moveFaqCategory(c.id, dir);
      if (!r.ok) notify.error("Order not saved", { description: r.error });
    });
  return (
    <li className="flex flex-col gap-3 rounded-lg bg-card p-4 shadow-card lg:flex-row lg:items-center lg:gap-4">
      <div className="min-w-0 flex-1">
        <p className="font-ui text-[16px] font-semibold text-ink">{c.name}</p>
        <p className="mt-1 text-[14px] text-muted">
          <Link href={`/admin/faqs?category=${c.slug}`} className="xm-link">
            {c.questions} {c.questions === 1 ? "question" : "questions"}
          </Link>
          {c.note ? " · has a note" : ""}
        </p>
        {c.note ? <p className="mt-1.5 line-clamp-2 text-[14px] text-body">{c.note}</p> : null}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {canEdit ? (
          <>
            <button type="button" className={rowButton} disabled={pending || first} aria-label={`Move up: ${c.name}`} onClick={() => move("up")}>
              <ArrowUp aria-hidden /> Up
            </button>
            <button type="button" className={rowButton} disabled={pending || last} aria-label={`Move down: ${c.name}`} onClick={() => move("down")}>
              <ArrowDown aria-hidden /> Down
            </button>
            <Dialog open={editing} onOpenChange={setEditing}>
              <DialogTrigger className={rowButton} aria-label={`Edit: ${c.name}`}>
                <Pencil aria-hidden /> Edit
              </DialogTrigger>
              <DialogContent title={`Edit ${c.name}`} side="sheet">
                <CategoryForm category={c} onDone={() => setEditing(false)} />
              </DialogContent>
            </Dialog>
          </>
        ) : null}
        {canDelete ? (
          <Confirm
            trigger={
              <button type="button" className={`${rowButton} text-danger`} aria-label={`Delete: ${c.name}`}>
                <Trash2 aria-hidden /> Delete
              </button>
            }
            title={`Delete “${c.name}”?`}
            body={c.questions ? "This category still has questions. Move or delete them first." : "Advisors will no longer see this category."}
            confirmLabel="Delete"
            destructive
            onConfirm={async () => {
              const r = await deleteFaqCategory(c.id);
              if (!r.ok) return void notify.error("Not deleted", { description: r.error });
              notify.success("Category deleted");
            }}
          />
        ) : null}
      </div>
    </li>
  );
}

export function FaqCategoriesEditor({ categories }: { categories: Category[] }) {
  const [adding, setAdding] = useState(false);
  const canCreate = useCan("create");
  return (
    <div>
      <div className={canCreate ? "mb-5" : "hidden"}>
        <Dialog open={adding} onOpenChange={setAdding}>
          <DialogTrigger asChild>
            <Button>
              <Plus aria-hidden /> New category
            </Button>
          </DialogTrigger>
          <DialogContent title="New category" description="A group of questions advisors can pick on the FAQs page." side="sheet">
            <CategoryForm onDone={() => setAdding(false)} />
          </DialogContent>
        </Dialog>
      </div>
      {categories.length ? (
        <ul className="space-y-2">
          {categories.map((c, i) => (
            <Row key={c.id} c={c} first={i === 0} last={i === categories.length - 1} />
          ))}
        </ul>
      ) : (
        <EmptyState title="No categories yet" body="Add the first one, then add questions to it." />
      )}
    </div>
  );
}

"use client";

import { useState, useTransition } from "react";
import { MapPin, Pencil, Plus, Tag } from "lucide-react";
import { deleteCategory, saveCategory } from "@/app/actions/admin";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";
import { MoreMenu } from "@/components/admin/editor";
import { rowButton } from "@/components/admin/faq-admin-list";
import { SwitchLine } from "@/components/admin/hub-form-bits";
import { Badge, EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { useCan } from "@/components/admin/permissions";
import { keepPage } from "@/lib/keep-page";

type Category = {
  id: string;
  name: string;
  description: string | null;
  is_destination: boolean;
  courses: number;
};

function CategoryForm({ category, onDone }: { category?: Category; onDone: () => void }) {
  const [name, setName] = useState(category?.name ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  const [isDestination, setIsDestination] = useState(category?.is_destination ?? true);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await keepPage(saveCategory)(category?.id ?? null, {
            name,
            description,
            is_destination: isDestination,
          });
          if (!r.ok) return void notify.error("Not saved", { description: r.error });
          notify.success(category ? "Category saved" : "Category added");
          onDone();
        });
      }}
    >
      <Field label="Name" htmlFor="c-name">
        <Input id="c-name" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Description" htmlFor="c-desc" optional>
        <Input id="c-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <SwitchLine label="Destination" hint="A place, not a topic. Overview counts the places advisors look at most." checked={isDestination} onChange={setIsDestination} />
      <Button type="submit" loading={pending} disabled={name.trim().length < 2}>
        Save category
      </Button>
    </form>
  );
}

export function CategoriesEditor({ categories }: { categories: Category[] }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const canCreate = useCan("create");
  const canEdit = useCan("update");
  const add = canCreate ? (
    <div data-tour="add" className="w-fit">
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogTrigger asChild>
          <Button>
            <Plus aria-hidden /> New category
          </Button>
        </DialogTrigger>
        <DialogContent title="New category" description="A place or a topic to group courses by." side="sheet">
          <CategoryForm onDone={() => setAdding(false)} />
        </DialogContent>
      </Dialog>
    </div>
  ) : null;
  if (!categories.length) return <EmptyState icon={<Tag aria-hidden />} title="No categories yet" body="Categories are the places and topics advisors filter the courses by." action={add} />;
  return (
    <div className="space-y-5">
      {add}
      <ul data-tour="list" className="grid gap-3 md:grid-cols-2">
        {categories.map((c) => (
          <li key={c.id} className="flex items-start gap-4 rounded-lg bg-card p-5 shadow-card">
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-sunken text-body">
              {c.is_destination ? <MapPin aria-hidden className="size-5 stroke-[1.75]" /> : <Tag aria-hidden className="size-5 stroke-[1.75]" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-ui text-[16px] font-semibold text-ink">{c.name}</p>
              {c.description ? <p className="mt-0.5 text-[15px] text-muted">{c.description}</p> : null}
              <div className="mt-2 flex gap-2">
                <Badge tone={c.is_destination ? "info" : "neutral"}>{c.is_destination ? "Destination" : "Topic"}</Badge>
                <Badge tone="neutral">
                  {c.courses} {c.courses === 1 ? "course" : "courses"}
                </Badge>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {canEdit ? (
                  <Dialog open={editing === c.id} onOpenChange={(o) => setEditing(o ? c.id : null)}>
                    <DialogTrigger aria-label={`Edit ${c.name}`} className={rowButton}>
                      <Pencil aria-hidden /> Edit
                    </DialogTrigger>
                    <DialogContent title={`Edit ${c.name}`} side="sheet">
                      <CategoryForm category={c} onDone={() => setEditing(null)} />
                    </DialogContent>
                  </Dialog>
                ) : null}
                <MoreMenu
                  name={c.name}
                  remove={{
                    run: () => deleteCategory(c.id),
                    label: "Delete this category",
                    title: `Delete “${c.name}”?`,
                    body: c.courses ? `${c.courses === 1 ? "1 course" : `${c.courses} courses`} will have no category.` : "No course uses it.",
                  }}
                />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

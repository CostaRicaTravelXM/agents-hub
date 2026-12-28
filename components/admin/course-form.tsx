"use client";

import { useState } from "react";
import { createCourse, updateCourse } from "@/app/actions/admin";
import { Editor, MoreOptions } from "@/components/admin/editor";
import { PhotoField, SlugField, SwitchLine, TitleField, useSlug } from "@/components/admin/hub-form-bits";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/form";
import { slugify } from "@/lib/utils";
import type { Tables } from "@/lib/database.types";

type Course = Pick<
  Tables<"courses">,
  "id" | "title" | "slug" | "subtitle" | "description" | "category_id" | "level" | "estimated_minutes" | "certificate_enabled" | "featured" | "cover_key" | "updated_at"
>;

export function CourseForm({ course, categories }: { course?: Course; categories: { id: string; name: string }[] }) {
  const s = useSlug(course?.title ?? "", course?.slug ?? "", Boolean(course));
  const [subtitle, setSubtitle] = useState(course?.subtitle ?? "");
  const [description, setDescription] = useState(course?.description ?? "");
  const [categoryId, setCategoryId] = useState(course?.category_id ?? "");
  const [level, setLevel] = useState(course?.level ?? "foundation");
  const [minutes, setMinutes] = useState(course?.estimated_minutes?.toString() ?? "");
  const [certificate, setCertificate] = useState(course?.certificate_enabled ?? true);
  const [featured, setFeatured] = useState(course?.featured ?? false);
  const [cover, setCover] = useState<string | null>(course?.cover_key ?? null);

  return (
    <Editor
      values={{
        title: s.title,
        slug: s.slug || slugify(s.title),
        subtitle,
        description,
        category_id: categoryId || null,
        level,
        estimated_minutes: minutes ? Number(minutes) : null,
        certificate_enabled: certificate,
        featured,
        cover_key: cover,
      }}
      openedAt={course?.updated_at}
      save={(v, openedAt) => (course ? updateCourse(course.id, v, openedAt) : createCourse(v))}
      saveLabel={course ? "Save details" : "Create course"}
      done={course ? "Course saved" : "Course created"}
      idOf={(name) => (name === "category_id" ? "category" : name === "estimated_minutes" ? "minutes" : name)}
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]"
    >
      <div className="space-y-5">
        <TitleField s={s} />
        <Field label="Description" htmlFor="description" optional hint="What the advisor will learn, in a few sentences.">
          <Textarea id="description" rows={6} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} />
        </Field>
        <Field label="Category" htmlFor="category">
          <NativeSelect id="category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">No category</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <MoreOptions inside={{ Subtitle: Boolean(subtitle), Level: level !== "foundation", Minutes: Boolean(minutes), Certificate: certificate, "Shown first": featured, "Web address": false }}>
          <Field label="Subtitle" htmlFor="subtitle" optional hint="One line under the title on the course card.">
            <Input id="subtitle" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} maxLength={200} />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Level" htmlFor="level">
              <NativeSelect id="level" value={level} onChange={(e) => setLevel(e.target.value as typeof level)}>
                <option value="foundation">Foundation</option>
                <option value="advanced">Advanced</option>
                <option value="specialist">Specialist</option>
              </NativeSelect>
            </Field>
            <Field label="Estimated minutes" htmlFor="minutes" optional>
              <Input id="minutes" type="number" min={0} max={10000} inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </Field>
          </div>
          <SwitchLine label="Certificate on completion" hint="Given when every required lesson is done." checked={certificate} onChange={setCertificate} />
          <SwitchLine label="Featured" hint="Recommended first to advisors." checked={featured} onChange={setFeatured} />
          <SlugField s={s} base="/courses" />
        </MoreOptions>
      </div>
      <PhotoField value={cover} onChange={setCover} scope="covers" label="Cover photo" hint="Landscape JPG or WebP, at least 1600 px wide." slotLabel="Course cover photo" />
    </Editor>
  );
}

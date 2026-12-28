"use client";

import { useState } from "react";
import Image from "next/image";
import { Field, Input, NativeSelect, Switch } from "@/components/ui/form";
import { RichTextEditor } from "@/components/admin/rich-text-editor";
import { Uploader } from "@/components/admin/uploader";
import { mediaUrl } from "@/lib/media";
import { slugify } from "@/lib/utils";

export type Status = "draft" | "published" | "archived";

/** Title + URL slug pair: the slug follows the title until someone edits it. */
export function useSlug(initialTitle: string, initialSlug: string, isExisting: boolean) {
  const [title, setTitle] = useState(initialTitle);
  const [slug, setSlug] = useState(initialSlug);
  const [touched, setTouched] = useState(isExisting);
  return {
    title,
    slug,
    onTitle: (v: string) => {
      setTitle(v);
      if (!touched) setSlug(slugify(v));
    },
    onSlug: (v: string) => {
      setTouched(true);
      setSlug(slugify(v));
    },
  };
}

export function TitleField({ s, label = "Title" }: { s: ReturnType<typeof useSlug>; label?: string }) {
  return (
    <Field label={label} htmlFor="title">
      <Input id="title" value={s.title} onChange={(e) => s.onTitle(e.target.value)} required />
    </Field>
  );
}

/** The last part of the page's address. It writes itself from the title, so it lives in "More options". */
export function SlugField({ s, base }: { s: ReturnType<typeof useSlug>; base: string }) {
  return (
    <Field label="Web address" htmlFor="slug" hint={`It follows the title by itself: ${base}/${s.slug || "…"}`}>
      <Input id="slug" value={s.slug} onChange={(e) => s.onSlug(e.target.value)} />
    </Field>
  );
}

export function StatusField({ value, onChange, hint }: { value: Status; onChange: (v: Status) => void; hint?: string }) {
  return (
    <Field label="Status" htmlFor="status" hint={hint ?? "Advisors only see what is published."}>
      <NativeSelect id="status" value={value} onChange={(e) => onChange(e.target.value as Status)}>
        <option value="draft">Draft</option>
        <option value="published">Published</option>
        <option value="archived">Archived</option>
      </NativeSelect>
    </Field>
  );
}

/** An on/off choice with what it does beside it. The whole line can be pressed. */
export function SwitchLine({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
      <span>
        <span className="block font-ui text-[15px] font-semibold text-ink">{label}</span>
        <span className="block text-[15px] text-muted">{hint}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}

/** The long text of a page, with its formatting buttons. */
export function TextField({ label, name, value, onChange }: { label: string; name: string; value: unknown; onChange: (json: unknown) => void }) {
  return (
    <div className="space-y-2">
      <p className="font-ui text-[15px] font-semibold text-ink">
        {label} <span className="ml-1 font-normal text-muted">optional</span>
      </p>
      <RichTextEditor value={value} onChange={onChange} label={name} />
    </div>
  );
}

/** The Zoho form a FAM trip or an offer opens, and the words on its button. */
export function InterestForm({ url, onUrl, label, onLabel, hint, labelHint }: { url: string; onUrl: (v: string) => void; label: string; onLabel: (v: string) => void; hint?: string; labelHint?: string }) {
  return (
    <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_200px]">
      <Field label="Interest form link" htmlFor="cta_url" optional hint={hint ?? "A Zoho form. The advisor’s name and email are filled in for them."}>
        <Input id="cta_url" type="url" inputMode="url" value={url} onChange={(e) => onUrl(e.target.value)} />
      </Field>
      <Field label="Button text" htmlFor="cta_label" optional hint={labelHint}>
        <Input id="cta_label" value={label} onChange={(e) => onLabel(e.target.value)} maxLength={40} />
      </Field>
    </div>
  );
}

/** Photo upload with a live preview, for covers and posters. */
export function PhotoField({
  value,
  onChange,
  scope,
  label,
  hint,
  slotLabel,
  ratio = "16/10",
}: {
  value: string | null;
  onChange: (key: string | null) => void;
  scope: string;
  label: string;
  hint?: string;
  slotLabel: string;
  ratio?: "16/10" | "16/9" | "3/4";
}) {
  const url = mediaUrl(value);
  const ratioClass = ratio === "16/9" ? "aspect-video" : ratio === "3/4" ? "aspect-[3/4] max-w-[260px]" : "aspect-[16/10]";
  return (
    <div className="space-y-3">
      <div className={`relative overflow-hidden rounded-lg bg-sunken ${ratioClass}`}>
        {url ? (
          <Image src={url} alt="" fill sizes="340px" className="object-cover" />
        ) : (
          <div className="xm-photo-slot absolute inset-0">
            <span className="xm-photo-slot__label">{slotLabel}</span>
          </div>
        )}
      </div>
      <Uploader
        kind="image"
        scope={scope}
        label={label}
        hint={hint}
        current={value ? { name: value.split("/").pop() ?? "photo" } : null}
        onUploaded={(u) => onChange(u.key)}
        onClear={() => onChange(null)}
      />
    </div>
  );
}

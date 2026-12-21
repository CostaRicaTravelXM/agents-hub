"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { deleteEssential, saveEssential } from "@/app/actions/travel-essentials";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/form";
import { notify } from "@/components/ui/toast";
import { FormFooter, PhotoField, StatusField, TitleSlugFields, useSlug, type Status } from "@/components/admin/hub-form-bits";
import { AMAZON_URL_HINT, LAYERS, LAYER_LABEL, PRIORITIES, PRIORITY_LABEL, isAmazonUrl, type Guide, type Layer, type Priority } from "@/lib/hub/essentials";

export type EssentialFormItem = {
  id: string;
  slug: string;
  title: string;
  layer: Layer;
  description: string | null;
  intro: string | null;
  image_key: string | null;
  image_alt: string | null;
  guide: Guide;
  amazon_url: string | null;
  sort_order: number;
  status: Status;
};

type ProductDraft = { name: string; why: string; priority: Priority; keywords: string };
type SectionDraft = { heading: string; body: string; products: ProductDraft[] };

const lines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
const paragraphs = (text: string) =>
  text
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.replace(/\s*\r?\n\s*/g, " ").trim())
    .filter(Boolean);

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

const small = "inline-flex h-11 items-center gap-1.5 rounded-md px-3 font-ui text-[15px] font-semibold whitespace-nowrap text-ink transition-colors duration-120 ease-standard hover:bg-sunken disabled:opacity-[.42]";
const iconButton = "grid size-11 place-items-center rounded-md text-ink transition-colors duration-120 ease-standard hover:bg-sunken disabled:opacity-[.42]";

export function EssentialForm({ item, others, nextOrder = 0 }: { item?: EssentialFormItem; others: { slug: string; title: string; layer: Layer }[]; nextOrder?: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const s = useSlug(item?.title ?? "", item?.slug ?? "", Boolean(item));
  const [layer, setLayer] = useState<Layer>(item?.layer ?? "general");
  const [description, setDescription] = useState(item?.description ?? "");
  const [intro, setIntro] = useState(item?.intro ?? "");
  const [image, setImage] = useState<string | null>(item?.image_key ?? null);
  const [imageAlt, setImageAlt] = useState(item?.image_alt ?? "");
  const [amazonUrl, setAmazonUrl] = useState(item?.amazon_url ?? "");
  const [order, setOrder] = useState(String(item?.sort_order ?? nextOrder));
  const [status, setStatus] = useState<Status>(item?.status ?? "draft");
  const [setting, setSetting] = useState((item?.guide.setting ?? []).join("\n\n"));
  const [sections, setSections] = useState<SectionDraft[]>(
    (item?.guide.sections ?? []).map((sec) => ({ heading: sec.heading, body: sec.body ?? "", products: sec.products.map((p) => ({ name: p.name, why: p.why, priority: p.priority, keywords: p.keywords ?? "" })) })),
  );
  const [skip, setSkip] = useState((item?.guide.skip ?? []).join("\n"));
  const [luggage, setLuggage] = useState((item?.guide.luggage ?? []).join("\n"));
  const [note, setNote] = useState(item?.guide.note ?? "");
  const [pairs, setPairs] = useState<string[]>(item?.guide.pairs ?? []);
  const [error, setError] = useState<string | null>(null);

  const linkError = amazonUrl.trim() && !isAmazonUrl(amazonUrl) ? `That is not an Amazon link. ${AMAZON_URL_HINT}` : null;
  const productTotal = sections.reduce((n, sec) => n + sec.products.filter((p) => p.name.trim()).length, 0);

  const setSection = (i: number, patch: Partial<SectionDraft>) => setSections((list) => list.map((sec, j) => (j === i ? { ...sec, ...patch } : sec)));
  const setProduct = (i: number, k: number, patch: Partial<ProductDraft>) =>
    setSections((list) => list.map((sec, j) => (j === i ? { ...sec, products: sec.products.map((p, m) => (m === k ? { ...p, ...patch } : p)) } : sec)));

  const submit = () =>
    start(async () => {
      setError(null);
      if (linkError) {
        setError(linkError);
        return void notify.error("Not saved", { description: linkError });
      }
      const r = await saveEssential(item?.id ?? null, {
        title: s.title,
        slug: s.slug,
        layer,
        description,
        intro,
        image_key: image,
        image_alt: imageAlt,
        amazon_url: amazonUrl,
        sort_order: order.trim() === "" ? 0 : Number(order),
        status,
        guide: {
          setting: paragraphs(setting),
          // A part or product left completely empty is dropped; a half-filled one is reported.
          sections: sections
            .map((sec) => ({ heading: sec.heading, body: sec.body, products: sec.products.filter((p) => p.name.trim() || p.why.trim()) }))
            .filter((sec) => sec.heading.trim() || sec.body.trim() || sec.products.length),
          skip: lines(skip),
          luggage: lines(luggage),
          note,
          pairs,
        },
      });
      if (!r.ok) {
        setError(r.error);
        return void notify.error("Not saved", { description: r.error });
      }
      notify.success(item ? "Collection saved" : "Collection created");
      if (!item && r.data) router.push(`/admin/travel-essentials/${r.data.id}`);
    });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]"
      noValidate
    >
      <div className="space-y-5">
        <TitleSlugFields s={s} base="/travel-essentials" />
        <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_160px]">
          <Field label="Kind of list" htmlFor="layer" hint="Decides which group it appears in for advisors.">
            <NativeSelect id="layer" value={layer} onChange={(e) => setLayer(e.target.value as Layer)}>
              {LAYERS.map((l) => (
                <option key={l} value={l}>
                  {LAYER_LABEL[l]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Order" htmlFor="sort_order" hint="Lower numbers come first.">
            <Input id="sort_order" type="number" inputMode="numeric" min={0} max={9999} step={1} value={order} onChange={(e) => setOrder(e.target.value)} />
          </Field>
        </div>
        <Field label="One line for the card" htmlFor="description" optional hint="Shown under the title in the list of collections, and in the message advisors send.">
          <Input id="description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
        </Field>
        <Field label="Sentence under the title" htmlFor="intro" optional hint="Opens the collection's page.">
          <Textarea id="intro" rows={2} value={intro} onChange={(e) => setIntro(e.target.value)} maxLength={400} />
        </Field>
        <Field
          label="Amazon list link"
          htmlFor="amazon_url"
          optional
          error={linkError}
          hint={`${AMAZON_URL_HINT}. Leave it empty and advisors see “Coming soon”, with no buttons.`}
        >
          <Input id="amazon_url" type="url" inputMode="url" placeholder="https://www.amazon.com/…" value={amazonUrl} onChange={(e) => setAmazonUrl(e.target.value)} aria-invalid={linkError ? true : undefined} />
        </Field>

        <fieldset className="space-y-5 rounded-lg border border-line p-4 md:p-6">
          <legend className="px-2 font-ui text-[18px] font-semibold text-ink">The guide</legend>
          <p className="text-[15px] text-muted">
            Advisors read this top to bottom, like an article. {productTotal} {productTotal === 1 ? "product" : "products"} so far.
          </p>
          <Field label="The place or activity" htmlFor="setting" optional hint="What the weather and terrain ask of a traveler. Leave an empty line between paragraphs; the first one is shown larger.">
            <Textarea id="setting" rows={6} value={setting} onChange={(e) => setSetting(e.target.value)} />
          </Field>

          {sections.map((sec, i) => (
            <fieldset key={i} className="space-y-4 rounded-lg bg-sunken p-4 md:p-5">
              <legend className="sr-only">Part {i + 1}</legend>
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <p className="font-ui text-[16px] font-semibold whitespace-nowrap text-ink">Part {i + 1}</p>
                <div className="flex items-center">
                  <button type="button" className={iconButton} aria-label={`Move part ${i + 1} up`} disabled={i === 0} onClick={() => setSections((list) => move(list, i, i - 1))}>
                    <ArrowUp aria-hidden className="size-5 stroke-[1.75]" />
                  </button>
                  <button type="button" className={iconButton} aria-label={`Move part ${i + 1} down`} disabled={i === sections.length - 1} onClick={() => setSections((list) => move(list, i, i + 1))}>
                    <ArrowDown aria-hidden className="size-5 stroke-[1.75]" />
                  </button>
                  <button type="button" className={`${small} text-danger`} onClick={() => setSections((list) => list.filter((_, j) => j !== i))}>
                    <Trash2 aria-hidden className="size-5 stroke-[1.75]" /> Remove part
                  </button>
                </div>
              </div>
              <Field label="Heading" htmlFor={`part-${i}-heading`} hint="A moment or a need, such as “When the rain comes”.">
                <Input id={`part-${i}-heading`} value={sec.heading} onChange={(e) => setSection(i, { heading: e.target.value })} maxLength={120} />
              </Field>
              <Field label="Opening sentence" htmlFor={`part-${i}-body`} optional>
                <Textarea id={`part-${i}-body`} rows={2} value={sec.body} onChange={(e) => setSection(i, { body: e.target.value })} maxLength={1200} />
              </Field>

              <ol className="space-y-3">
                {sec.products.map((p, k) => (
                  <li key={k} className="space-y-3 rounded-md bg-card p-4 shadow-card">
                    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_190px]">
                      <Field label={`Product ${k + 1}`} htmlFor={`part-${i}-product-${k}-name`}>
                        <Input id={`part-${i}-product-${k}-name`} value={p.name} onChange={(e) => setProduct(i, k, { name: e.target.value })} maxLength={120} />
                      </Field>
                      <Field label="Priority" htmlFor={`part-${i}-product-${k}-priority`}>
                        <NativeSelect id={`part-${i}-product-${k}-priority`} value={p.priority} onChange={(e) => setProduct(i, k, { priority: e.target.value as Priority })}>
                          {PRIORITIES.map((pr) => (
                            <option key={pr} value={pr}>
                              {PRIORITY_LABEL[pr]}
                            </option>
                          ))}
                        </NativeSelect>
                      </Field>
                    </div>
                    <Field label="Why it matters" htmlFor={`part-${i}-product-${k}-why`} hint="One or two plain sentences.">
                      <Textarea id={`part-${i}-product-${k}-why`} rows={2} value={p.why} onChange={(e) => setProduct(i, k, { why: e.target.value })} maxLength={400} />
                    </Field>
                    <Field label="Amazon search words" htmlFor={`part-${i}-product-${k}-keywords`} optional hint="For the team when choosing the listing. Advisors do not see them.">
                      <Input id={`part-${i}-product-${k}-keywords`} value={p.keywords} onChange={(e) => setProduct(i, k, { keywords: e.target.value })} maxLength={200} />
                    </Field>
                    <div className="flex flex-wrap items-center justify-end">
                      <button type="button" className={iconButton} aria-label={`Move product ${k + 1} up`} disabled={k === 0} onClick={() => setSection(i, { products: move(sec.products, k, k - 1) })}>
                        <ArrowUp aria-hidden className="size-5 stroke-[1.75]" />
                      </button>
                      <button type="button" className={iconButton} aria-label={`Move product ${k + 1} down`} disabled={k === sec.products.length - 1} onClick={() => setSection(i, { products: move(sec.products, k, k + 1) })}>
                        <ArrowDown aria-hidden className="size-5 stroke-[1.75]" />
                      </button>
                      <button type="button" className={`${small} text-danger`} onClick={() => setSection(i, { products: sec.products.filter((_, m) => m !== k) })}>
                        <Trash2 aria-hidden className="size-5 stroke-[1.75]" /> Remove product
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
              <button type="button" className={small} onClick={() => setSection(i, { products: [...sec.products, { name: "", why: "", priority: "recommended", keywords: "" }] })}>
                <Plus aria-hidden className="size-5 stroke-[1.75]" /> Add a product to part {i + 1}
              </button>
            </fieldset>
          ))}
          <button type="button" className={`${small} border border-control bg-card`} onClick={() => setSections((list) => [...list, { heading: "", body: "", products: [] }])}>
            <Plus aria-hidden className="size-5 stroke-[1.75]" /> Add a part
          </button>

          <Field label="You do not need to buy" htmlFor="skip" optional hint="What operators or lodges provide, or what is cheaper to buy there. One per line.">
            <Textarea id="skip" rows={3} value={skip} onChange={(e) => setSkip(e.target.value)} />
          </Field>
          <Field label="Luggage and safety notes" htmlFor="luggage" optional hint="Carry-on rules, liquids, small-plane limits. One per line.">
            <Textarea id="luggage" rows={3} value={luggage} onChange={(e) => setLuggage(e.target.value)} />
          </Field>
          <Field label="Good to know" htmlFor="note" optional hint="This collection's own note, such as a park rule.">
            <Textarea id="note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} />
          </Field>

          {others.length ? (
            <fieldset>
              <legend className="font-ui text-[15px] font-semibold text-ink">
                Pairs well with <span className="ml-1.5 font-normal text-muted">optional, up to 6</span>
              </legend>
              <ul className="mt-2 grid gap-x-4 sm:grid-cols-2">
                {others.map((o) => {
                  const checked = pairs.includes(o.slug);
                  return (
                    <li key={o.slug}>
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] text-ink">
                        <input
                          type="checkbox"
                          className="size-5 shrink-0 accent-primary"
                          checked={checked}
                          disabled={!checked && pairs.length >= 6}
                          onChange={(e) => setPairs((list) => (e.target.checked ? [...list, o.slug] : list.filter((x) => x !== o.slug)))}
                        />
                        <span>
                          {o.title} <span className="text-muted">· {LAYER_LABEL[o.layer]}</span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          ) : null}
        </fieldset>

        <StatusField value={status} onChange={setStatus} hint="Only published collections are visible to advisors." />
        <FormFooter
          pending={pending}
          saveLabel={item ? "Save collection" : "Create collection"}
          error={error}
          onDelete={item ? () => deleteEssential(item.id) : undefined}
          deleteTitle={item ? `Delete “${item.title}”?` : undefined}
          deleteBody="Advisors will no longer see it, and links to its page stop working. This cannot be undone."
          afterDelete="/admin/travel-essentials"
        />
      </div>
      <div className="space-y-5">
        <PhotoField value={image} onChange={setImage} scope="travel-essentials" label="Cover photo" hint="Landscape JPG or WebP, at least 1600 px wide." slotLabel="Cover photo" />
        <Field label="What the photo shows" htmlFor="image_alt" optional hint="One short sentence, read aloud to people who cannot see the photo.">
          <Input id="image_alt" value={imageAlt} onChange={(e) => setImageAlt(e.target.value)} maxLength={200} />
        </Field>
      </div>
    </form>
  );
}

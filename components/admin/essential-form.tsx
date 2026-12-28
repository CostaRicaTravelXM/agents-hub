"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { saveEssential } from "@/app/actions/travel-essentials";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/form";
import { Editor, Fold, MoreOptions } from "@/components/admin/editor";
import { PhotoField, SlugField, StatusField, TitleField, useSlug, type Status } from "@/components/admin/hub-form-bits";
import { EssentialImport } from "@/components/admin/essential-import";
import { ProductPicture } from "@/components/hub/product-picture";
import type { DraftProduct, DraftSection } from "@/lib/hub/amazon-import";
import {
  AMAZON_URL_HINT,
  LAYERS,
  LAYER_LABEL,
  PRIORITIES,
  PRIORITY_LABEL,
  asinFromUrl,
  cleanProductUrl,
  isAmazonUrl,
  missingWhyMessage,
  normalizeAmazonImageUrl,
  productsMissingWhy,
  type Guide,
  type Layer,
  type Priority,
} from "@/lib/hub/essentials";
import { moveItem } from "@/lib/hub/home";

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
  updated_at: string;
};

type ProductDraft = DraftProduct;
/** `key` keeps a part's line open while the parts change places; it is never saved. */
type SectionDraft = DraftSection & { key?: number };

function keyed(list: SectionDraft[]) {
  let top = Math.max(0, ...list.map((s) => s.key ?? 0));
  return list.map((s) => (s.key ? s : { ...s, key: ++top }));
}

/** From a place in the server's answer ("guide.sections.0.products.2.why") to the id of its field. */
function fieldId(path: string) {
  const m = /^guide\.sections\.(\d+)(?:\.products\.(\d+))?\.?(\w*)/.exec(path);
  if (!m) return path.replace(/^guide\./, "").replace(/\.\d+$/, "");
  const [, i, k, name] = m;
  if (k === undefined) return `part-${i}-${name === "body" ? "body" : "heading"}`;
  return `part-${i}-product-${k}-${({ amazon_url: "link", asin: "link", image_url: "picture" } as Record<string, string>)[name] ?? name}`;
}

const PRODUCT_LINK_ERROR = "That is not an Amazon link. It starts with https://www.amazon.com/ or https://a.co/";
const PICTURE_LINK_ERROR = "That is not an Amazon picture. It starts with https://m.media-amazon.com/";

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

const small = "inline-flex h-11 items-center gap-1.5 rounded-md px-3 font-ui text-[15px] font-semibold whitespace-nowrap text-ink transition-colors duration-120 ease-standard hover:bg-sunken disabled:opacity-[.42]";
const iconButton = "grid size-11 place-items-center rounded-md text-ink transition-colors duration-120 ease-standard hover:bg-sunken disabled:opacity-[.42]";

export function EssentialForm({ item, others, nextOrder = 0 }: { item?: EssentialFormItem; others: { slug: string; title: string; layer: Layer }[]; nextOrder?: number }) {
  const router = useRouter();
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
  const [sections, setSections] = useState<SectionDraft[]>(() =>
    keyed((item?.guide.sections ?? []).map((sec) => ({ heading: sec.heading, body: sec.body ?? "", products: sec.products.map((p) => ({ name: p.name, why: p.why ?? "", priority: p.priority, keywords: p.keywords ?? "", amazon_url: p.amazon_url ?? "", image_url: p.image_url ?? "" })) }))),
  );
  // The parts that were here when the page opened start closed; a new one starts open.
  const [firstNew] = useState(sections.length + 1);
  const [skip, setSkip] = useState((item?.guide.skip ?? []).join("\n"));
  const [luggage, setLuggage] = useState((item?.guide.luggage ?? []).join("\n"));
  const [note, setNote] = useState(item?.guide.note ?? "");
  const [pairs, setPairs] = useState<string[]>(item?.guide.pairs ?? []);

  const linkError = amazonUrl.trim() && !isAmazonUrl(amazonUrl) ? `That is not an Amazon link. ${AMAZON_URL_HINT}` : null;
  const productTotal = sections.reduce((n, sec) => n + sec.products.filter((p) => p.name.trim()).length, 0);

  const setSection = (i: number, patch: Partial<SectionDraft>) => setSections((list) => list.map((sec, j) => (j === i ? { ...sec, ...patch } : sec)));
  const setProduct = (i: number, k: number, patch: Partial<ProductDraft>) =>
    setSections((list) => list.map((sec, j) => (j === i ? { ...sec, products: sec.products.map((p, m) => (m === k ? { ...p, ...patch } : p)) } : sec)));

  const values = { title: s.title, slug: s.slug, layer, description, intro, image, imageAlt, amazonUrl, order, status, setting, sections, skip, luggage, note, pairs };

  const save = async (v: typeof values, openedAt: string | null): ReturnType<typeof saveEssential> => {
    if (linkError) return { ok: false, error: linkError, field: "amazon_url" };
    // A part or product left completely empty is dropped; a half-filled one is reported.
    const guideSections = v.sections
      .map((sec) => ({
        heading: sec.heading,
        body: sec.body,
        products: sec.products
          .filter((p) => p.name.trim() || p.why.trim() || p.amazon_url.trim() || p.image_url.trim())
          .map((p) => {
            // Tracking is removed from a product link; one that is not Amazon's goes as typed and is refused with its message.
            const link = p.amazon_url.trim() ? (cleanProductUrl(p.amazon_url) ?? p.amazon_url.trim()) : undefined;
            return { name: p.name, why: p.why, priority: p.priority, keywords: p.keywords, amazon_url: link, image_url: p.image_url.trim() || undefined, asin: asinFromUrl(link) ?? undefined };
          }),
      }))
      .filter((sec) => sec.heading.trim() || sec.body.trim() || sec.products.length);
    const missing = v.status === "published" ? productsMissingWhy({ sections: guideSections }) : [];
    if (missing.length) {
      const part = v.sections.findIndex((sec) => sec.products.some((p) => p.name.trim() && !p.why.trim()));
      const at = v.sections[part]?.products.findIndex((p) => p.name.trim() && !p.why.trim()) ?? -1;
      return { ok: false, error: missingWhyMessage(missing), field: at < 0 ? undefined : `guide.sections.${part}.products.${at}.why` };
    }
    return saveEssential(
      item?.id ?? null,
      {
        title: v.title,
        slug: v.slug,
        layer: v.layer,
        description: v.description,
        intro: v.intro,
        image_key: v.image,
        image_alt: v.imageAlt,
        amazon_url: v.amazonUrl,
        sort_order: v.order.trim() === "" ? 0 : Number(v.order),
        status: v.status,
        guide: {
          setting: paragraphs(v.setting),
          sections: guideSections,
          skip: lines(v.skip),
          luggage: lines(v.luggage),
          note: v.note,
          pairs: v.pairs,
        },
      },
      openedAt,
    );
  };

  const importCard = (
    <EssentialImport
      sections={sections}
      titleEmpty={!s.title.trim()}
      linkEmpty={!amazonUrl.trim()}
      onApply={(r) => {
        setSections(keyed(r.sections));
        if (r.title) s.onTitle(r.title);
        if (r.amazonUrl) setAmazonUrl(r.amazonUrl);
      }}
    />
  );

  return (
    <Editor
      values={values}
      openedAt={item?.updated_at}
      save={save}
      saveLabel={item ? "Save collection" : "Create collection"}
      done={item ? "Collection saved" : "Collection created"}
      onSaved={(data) => !item && data && router.push(`/admin/travel-essentials/${data.id}`)}
      idOf={fieldId}
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]"
    >
      <div className="space-y-5">
        <TitleField s={s} />
        <Field label="Kind of list" htmlFor="layer" hint="The group it appears in for advisors.">
          <NativeSelect id="layer" value={layer} onChange={(e) => setLayer(e.target.value as Layer)}>
            {LAYERS.map((l) => (
              <option key={l} value={l}>
                {LAYER_LABEL[l]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="One line for the card" htmlFor="description" optional hint="Also in the message advisors send.">
          <Input id="description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
        </Field>
        <Field
          label="Amazon list link"
          htmlFor="amazon_url"
          optional
          error={linkError}
          hint="Empty: advisors see “Coming soon”, with no buttons."
          help={`${AMAZON_URL_HINT}.`}
        >
          <Input id="amazon_url" type="url" inputMode="url" placeholder="https://www.amazon.com/…" value={amazonUrl} onChange={(e) => setAmazonUrl(e.target.value)} aria-invalid={linkError ? true : undefined} />
        </Field>

        {importCard}

        <section aria-labelledby="guide-title" className="space-y-4 pt-2">
          <div>
            <h2 id="guide-title" className="font-ui text-[18px] font-semibold text-ink">
              The guide
            </h2>
            <p className="mt-1 text-[15px] text-muted">
              Advisors read it from top to bottom. {productTotal} {productTotal === 1 ? "product" : "products"} so far.
            </p>
          </div>
          <Field label="The place or activity" htmlFor="setting" optional hint="The weather and the ground. An empty line starts a new paragraph.">
            <Textarea id="setting" rows={4} value={setting} onChange={(e) => setSetting(e.target.value)} />
          </Field>

          {sections.map((sec, i) => (
            <Fold
              key={sec.key}
              open={(sec.key ?? 0) >= firstNew}
              data-part={i + 1}
              className="bg-sunken"
              label={`Part ${i + 1}${sec.heading.trim() ? `: ${sec.heading.trim()}` : ""}`}
              note={<PartNote products={sec.products} />}
            >
              <div className="flex flex-wrap items-center justify-end">
                  <button type="button" className={iconButton} aria-label={`Move part ${i + 1} up`} disabled={i === 0} onClick={() => setSections((list) => moveItem(list, i, i - 1))}>
                    <ArrowUp aria-hidden className="size-5 stroke-[1.75]" />
                  </button>
                  <button type="button" className={iconButton} aria-label={`Move part ${i + 1} down`} disabled={i === sections.length - 1} onClick={() => setSections((list) => moveItem(list, i, i + 1))}>
                    <ArrowDown aria-hidden className="size-5 stroke-[1.75]" />
                  </button>
                  <button type="button" className={`${small} text-danger`} onClick={() => setSections((list) => list.filter((_, j) => j !== i))}>
                    <Trash2 aria-hidden className="size-5 stroke-[1.75]" /> Remove part
                  </button>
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
                    <Field label="Why it matters" htmlFor={`part-${i}-product-${k}-why`} hint={p.name.trim() && !p.why.trim() ? "Still to write: the collection cannot be published without it." : "One or two plain sentences."}>
                      <Textarea id={`part-${i}-product-${k}-why`} rows={2} value={p.why} onChange={(e) => setProduct(i, k, { why: e.target.value })} maxLength={400} />
                    </Field>
                    <Fold label="Link, picture and search words" note={productNote(p)}>
                      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_80px]">
                        <div className="min-w-0 space-y-3">
                          <Field
                            label="Amazon link"
                            htmlFor={`part-${i}-product-${k}-link`}
                            optional
                            error={p.amazon_url.trim() && !isAmazonUrl(p.amazon_url) ? PRODUCT_LINK_ERROR : null}
                            hint="This product’s own page on Amazon."
                          >
                            <Input id={`part-${i}-product-${k}-link`} type="url" inputMode="url" value={p.amazon_url} onChange={(e) => setProduct(i, k, { amazon_url: e.target.value })} maxLength={1000} />
                          </Field>
                          <Field
                            label="Picture link"
                            htmlFor={`part-${i}-product-${k}-picture`}
                            optional
                            error={p.image_url.trim() && !normalizeAmazonImageUrl(p.image_url) ? PICTURE_LINK_ERROR : null}
                            hint="On Amazon: right-click the picture, then “Copy image address”."
                          >
                            <Input id={`part-${i}-product-${k}-picture`} type="url" inputMode="url" value={p.image_url} onChange={(e) => setProduct(i, k, { image_url: e.target.value })} maxLength={1000} />
                          </Field>
                        </div>
                        {normalizeAmazonImageUrl(p.image_url) ? <ProductPicture key={p.image_url} src={normalizeAmazonImageUrl(p.image_url)!} alt={`Picture of ${p.name || `product ${k + 1}`}`} className="md:size-20" /> : null}
                      </div>
                      <Field label="Amazon search words" htmlFor={`part-${i}-product-${k}-keywords`} optional hint="For the team when choosing the listing. Advisors do not see them.">
                        <Input id={`part-${i}-product-${k}-keywords`} value={p.keywords} onChange={(e) => setProduct(i, k, { keywords: e.target.value })} maxLength={200} />
                      </Field>
                    </Fold>
                    <div className="flex flex-wrap items-center justify-end">
                      <button type="button" className={iconButton} aria-label={`Move product ${k + 1} up`} disabled={k === 0} onClick={() => setSection(i, { products: moveItem(sec.products, k, k - 1) })}>
                        <ArrowUp aria-hidden className="size-5 stroke-[1.75]" />
                      </button>
                      <button type="button" className={iconButton} aria-label={`Move product ${k + 1} down`} disabled={k === sec.products.length - 1} onClick={() => setSection(i, { products: moveItem(sec.products, k, k + 1) })}>
                        <ArrowDown aria-hidden className="size-5 stroke-[1.75]" />
                      </button>
                      <button type="button" className={`${small} text-danger`} onClick={() => setSection(i, { products: sec.products.filter((_, m) => m !== k) })}>
                        <Trash2 aria-hidden className="size-5 stroke-[1.75]" /> Remove product
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
              <button type="button" className={small} onClick={() => setSection(i, { products: [...sec.products, { name: "", why: "", priority: "recommended", keywords: "", amazon_url: "", image_url: "" }] })}>
                <Plus aria-hidden className="size-5 stroke-[1.75]" /> Add a product to part {i + 1}
              </button>
            </Fold>
          ))}
          <button type="button" className={`${small} border border-control bg-card`} onClick={() => setSections((list) => keyed([...list, { heading: "", body: "", products: [] }]))}>
            <Plus aria-hidden className="size-5 stroke-[1.75]" /> Add a part
          </button>
        </section>

        <StatusField value={status} onChange={setStatus} hint="Advisors only see published collections." />
        <MoreOptions
          inside={{
            "Sentence under the title": Boolean(intro),
            "You do not need to buy": Boolean(skip),
            "Luggage and safety": Boolean(luggage),
            "Good to know": Boolean(note),
            "Pairs well with": pairs.length > 0,
            "Photo description": Boolean(imageAlt),
            "Order and web address": false,
          }}
        >
          <Field label="Sentence under the title" htmlFor="intro" optional hint="Opens the collection’s page.">
            <Textarea id="intro" rows={2} value={intro} onChange={(e) => setIntro(e.target.value)} maxLength={400} />
          </Field>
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
          <Field label="What the photo shows" htmlFor="image_alt" optional hint="One short sentence, for people who cannot see it.">
            <Input id="image_alt" value={imageAlt} onChange={(e) => setImageAlt(e.target.value)} maxLength={200} />
          </Field>
          <Field label="Order" htmlFor="sort_order" hint="Lower numbers come first.">
            <Input id="sort_order" type="number" inputMode="numeric" min={0} max={9999} step={1} value={order} onChange={(e) => setOrder(e.target.value)} className="max-w-40" />
          </Field>
          <SlugField s={s} base="/travel-essentials" />
        </MoreOptions>
      </div>
      <PhotoField value={image} onChange={setImage} scope="travel-essentials" label="Cover photo" hint="Landscape JPG or WebP, at least 1600 px wide." slotLabel="Cover photo" />
    </Editor>
  );
}

/** What a closed part holds, and what still has to be written before it can be published. */
function PartNote({ products }: { products: ProductDraft[] }) {
  const named = products.filter((p) => p.name.trim());
  const owed = named.filter((p) => !p.why.trim()).length;
  return (
    <>
      {named.length} {named.length === 1 ? "product" : "products"}
      {owed ? <span className="font-semibold text-danger"> · {owed} without “Why it matters”</span> : null}
    </>
  );
}

const productNote = (p: ProductDraft) => [p.amazon_url.trim() ? "Has its Amazon link" : "No Amazon link yet", p.image_url.trim() ? "has a picture" : null].filter(Boolean).join(" · ");

"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CircleCheck, GripVertical, TriangleAlert } from "lucide-react";
import { Fold } from "@/components/admin/editor";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/form";
import { ProductPicture } from "@/components/hub/product-picture";
import { applyImport, importRoom, matchImport, parseImport, roomIn, shortenTitle, type DraftSection, type ImportChoices, type ImportItem, type ImportResult, type ProductMatch } from "@/lib/hub/amazon-import";
import { MAX_PARTS, MAX_PART_PRODUCTS } from "@/lib/hub/essentials";
import { buildBookmarklet } from "@/lib/hub/amazon-list-bookmarklet";

type Parsed = Extract<ImportResult, { ok: true }>;

export type ImportApplied = { sections: DraftSection[]; title?: string; amazonUrl?: string };

const short = (text: string, max = 90) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The "Copy my Amazon list" helper as a link to drag to the bookmarks bar.
 * React refuses to render a javascript: address, so it is set on the element directly.
 */
function HelperLink() {
  const link = useRef<HTMLAnchorElement>(null);
  const [clicked, setClicked] = useState(false);
  useEffect(() => {
    link.current?.setAttribute("href", buildBookmarklet());
  }, []);
  return (
    <span className="block">
      <a
        ref={link}
        data-helper-link
        draggable
        onClick={(e) => {
          e.preventDefault();
          setClicked(true);
        }}
        className="inline-flex min-h-11 cursor-grab items-center gap-2 rounded-pill border-2 border-dashed border-ink bg-card py-2 pr-5 pl-3 font-ui text-[16px] font-semibold text-ink active:cursor-grabbing"
      >
        <GripVertical aria-hidden className="size-5 stroke-[1.75] text-muted" /> Copy my Amazon list
      </a>
      {clicked ? (
        <span role="status" className="mt-2 block text-[15px] text-body">
          It does nothing here. Hold it and drag it up to your bookmarks bar, then use it on Amazon.
        </span>
      ) : null}
    </span>
  );
}

/**
 * "Import from your Amazon list": paste what the helper copied (or typed lines),
 * check the pairs, and fill the form. It only fills the form; the normal Save saves.
 */
export function EssentialImport({ sections, titleEmpty, linkEmpty, onApply }: { sections: DraftSection[]; titleEmpty: boolean; linkEmpty: boolean; onApply: (r: ImportApplied) => void }) {
  const id = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [suggested, setSuggested] = useState<ProductMatch[]>([]);
  const [picks, setPicks] = useState<string[]>([]);
  const [add, setAdd] = useState<Record<number, { on: boolean; name: string }>>({});
  const [target, setTarget] = useState("new");
  const [newHeading, setNewHeading] = useState("From the Amazon list");
  const [useTitle, setUseTitle] = useState(false);
  const [useLink, setUseLink] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const review = useRef<HTMLDivElement>(null);

  // The products as they were when the list was read: the review is about those.
  const products = useMemo(() => sections.flatMap((sec, i) => sec.products.map((p, k) => ({ ...p, part: i, at: k }))).filter((p) => p.name.trim()), [sections]);
  const flatIndex = useMemo(() => {
    // Position of each named product among all products, named or not, for applyImport.
    const out: number[] = [];
    let n = 0;
    for (const sec of sections) for (const p of sec.products) {
      if (p.name.trim()) out.push(n);
      n += 1;
    }
    return out;
  }, [sections]);

  const read = () => {
    setDone(null);
    const r = parseImport(text);
    if (!r.ok) {
      setParsed(null);
      return setError(r.error);
    }
    setError(null);
    const matches = matchImport(products, r.items);
    setSuggested(matches);
    setPicks(matches.map((m) => (m.keep ? "keep" : m.item === null ? "none" : String(m.item))));
    // An item that looks like a product which keeps its own link is probably that product: not added twice by default.
    const likelyKept = new Set(matches.filter((m) => m.keep && m.item !== null).map((m) => m.item as number));
    setAdd(Object.fromEntries(r.items.map((it, i) => [i, { on: !likelyKept.has(i), name: shortenTitle(it.name) }])));
    setTarget("new");
    setUseTitle(Boolean(r.title) && titleEmpty);
    setUseLink(Boolean(r.source) && linkEmpty);
    setParsed(r);
    requestAnimationFrame(() => review.current?.focus());
  };

  const items: ImportItem[] = parsed?.items ?? [];
  const taken = new Set(picks.filter((p) => p !== "keep" && p !== "none").map(Number));
  const loose = items.map((it, i) => ({ it, i })).filter(({ i }) => !taken.has(i));
  const adding = loose.filter(({ i }) => add[i]?.on);
  const linking = picks.filter((p) => p !== "keep" && p !== "none").length;

  const into = target === "new" ? "new" : Number(target);
  const room = importRoom(sections, into);
  const tooMany = adding.length > room;
  // More than one part takes: said before the form is filled, so the new parts are no surprise.
  const splits = !tooMany && adding.length > (into === "new" ? MAX_PART_PRODUCTS : roomIn(sections[into]));

  const apply = () => {
    if (!parsed || tooMany) return;
    const matches: ImportChoices["matches"] = [];
    picks.forEach((p, n) => {
      matches[flatIndex[n]] = p === "keep" ? "keep" : p === "none" ? null : Number(p);
    });
    const next = applyImport(sections, items, {
      matches,
      add: adding.map(({ i }) => ({ item: i, name: add[i].name })),
      target: into,
      newHeading,
    });
    onApply({ sections: next, title: useTitle && parsed.title ? parsed.title : undefined, amazonUrl: useLink && parsed.source ? parsed.source : undefined });
    setDone(
      [
        `The form below is filled: ${plural(linking, "product", "products")} linked${adding.length ? `, ${adding.length} added` : ""}.`,
        "Nothing is saved until you press the Save button at the bottom.",
        adding.length ? `The ${adding.length === 1 ? "new product needs its" : `${adding.length} new products need their`} “Why it matters” sentence before the collection can be published. Until then, save it as Draft.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
    setParsed(null);
    setText("");
  };

  return (
    <Fold data-amazon-import label={<h2>Import from your Amazon list</h2>} note="Brings in the products with their links and pictures.">
      {!parsed ? (
        <>
          <ol className="space-y-4 text-[16px] leading-[1.55] text-body">
            <li className="flex gap-3">
              <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-pill bg-ink font-ui text-[15px] font-semibold text-white">1</span>
              <span className="min-w-0 space-y-2">
                <span className="block">
                  <span className="sr-only">Step 1. </span>One time only: drag this helper up to your bookmarks bar. If you cannot see the bar, press Ctrl + Shift + B.
                </span>
                <HelperLink />
              </span>
            </li>
            <li className="flex gap-3">
              <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-pill bg-ink font-ui text-[15px] font-semibold text-white">2</span>
              <span className="min-w-0">
                <span className="sr-only">Step 2. </span>Open your list on Amazon and press “Copy my Amazon list” in the bookmarks bar. When it says how many products it found, press Copy.
              </span>
            </li>
            <li className="flex gap-3">
              <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-pill bg-ink font-ui text-[15px] font-semibold text-white">3</span>
              <span className="min-w-0">
                <span className="sr-only">Step 3. </span>Come back here, paste in the box below (Ctrl + V) and press “Read the list”.
              </span>
            </li>
          </ol>
          <p className="text-[15px] leading-[1.55] text-muted">Scroll is done for you. If the count looks wrong, untick what does not belong.</p>

          <Field
            label="Paste here"
            htmlFor={`${id}-paste`}
            error={error}
            hint="No helper? Type one product per line instead: name | product link from Amazon | picture link. The picture link is optional."
          >
            <Textarea id={`${id}-paste`} rows={4} value={text} onChange={(e) => setText(e.target.value)} aria-invalid={error ? true : undefined} spellCheck={false} className="text-[15px]" />
          </Field>
          <Button type="button" variant="secondary" onClick={read}>
            Read the list
          </Button>
          {done ? (
            <p role="status" className="flex gap-3 rounded-md bg-sunken p-4 text-[16px] leading-[1.55] text-ink">
              <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75]" />
              <span>{done}</span>
            </p>
          ) : null}
        </>
      ) : (
        <div ref={review} tabIndex={-1} className="space-y-6 outline-none" data-import-review>
          <div>
            <h3 className="font-ui text-[17px] font-semibold text-ink">Check the list: {plural(items.length, "product", "products")} read</h3>
            <p className="mt-1 text-[15px] leading-[1.55] text-muted">Nothing is saved yet. This only fills the form; you still press Save at the bottom.</p>
            {parsed.notes.length ? (
              <ul className="mt-3 space-y-1 text-[15px] leading-[1.55] text-body">
                {parsed.notes.map((n) => (
                  <li key={n} className="flex gap-2">
                    <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75]" /> {n}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {products.length ? (
            <div>
              <h4 className="font-ui text-[16px] font-semibold text-ink">Products already in this guide</h4>
              <p className="mt-1 text-[15px] leading-[1.55] text-muted">Each one gets the link and the picture of the Amazon product chosen beside it. Its name and its words stay as you wrote them. A product that already has a link keeps it unless you choose another one here.</p>
              <ul className="mt-3 divide-y divide-line border-y border-line">
                {products.map((p, n) => {
                  const pick = picks[n];
                  const item = pick !== "keep" && pick !== "none" ? items[Number(pick)] : null;
                  const hint = suggested[n];
                  const unsure = item && hint && hint.item === Number(pick) && hint.confidence === "check";
                  return (
                    <li key={`${p.part}-${p.at}`} className="grid gap-3 py-4 sm:grid-cols-[72px_minmax(0,1fr)]" data-import-product={p.name}>
                      <div className="hidden sm:block">{item?.image ? <ProductPicture key={item.image} src={item.image} alt="" className="size-[72px] md:size-[72px]" /> : <span aria-hidden className="block size-[72px] rounded-md bg-sunken" />}</div>
                      <div className="min-w-0 space-y-2">
                        <p className="text-[16px] leading-snug font-semibold text-ink">
                          {p.name}
                          {unsure ? (
                            <span className="ml-2 inline-flex items-center gap-1 rounded-pill bg-toucan/30 px-2.5 py-0.5 text-[15px] font-semibold whitespace-nowrap text-ink">
                              <TriangleAlert aria-hidden className="size-4 stroke-[1.75]" /> Check this one
                            </span>
                          ) : null}
                        </p>
                        <NativeSelect aria-label={`Amazon product for ${p.name}`} value={pick} onChange={(e) => setPicks((list) => list.map((v, j) => (j === n ? e.target.value : v)))}>
                          {p.amazon_url ? <option value="keep">Keep the link it already has</option> : null}
                          <option value="none">{p.amazon_url ? "No match: leave it as it is" : "No match"}</option>
                          {items.map((it, i) => (
                            <option key={i} value={String(i)}>
                              {short(it.name)}
                            </option>
                          ))}
                        </NativeSelect>
                        {pick === "keep" && hint?.item != null ? <p className="text-[15px] text-muted">It already has a link. The pasted list has something similar: “{short(items[hint.item].name, 70)}”. Choose it above to switch.</p> : null}
                        {pick === "none" && !p.amazon_url ? <p className="text-[15px] text-muted">Nothing in the pasted list looks like this product. Choose one above if it is there.</p> : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {loose.length ? (
            <div>
              <h4 className="font-ui text-[16px] font-semibold text-ink">{products.length ? "On the Amazon list, not in this guide" : "Products on the Amazon list"}</h4>
              <p className="mt-1 text-[15px] leading-[1.55] text-muted">Ticked ones are added as new products. Untick what does not belong. Amazon’s names are long, so each one is shortened: change it if you like. You write “Why it matters” for each one afterwards.</p>
              <ul className="mt-3 divide-y divide-line border-y border-line">
                {loose.map(({ it, i }) => (
                  <li key={i} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 py-4 sm:grid-cols-[auto_72px_minmax(0,1fr)]">
                    <input
                      id={`${id}-add-${i}`}
                      type="checkbox"
                      className="mt-3 size-5 shrink-0 accent-primary"
                      checked={add[i]?.on ?? false}
                      onChange={(e) => setAdd((a) => ({ ...a, [i]: { ...a[i], on: e.target.checked } }))}
                      aria-label={`Add as a new product: ${short(it.name, 70)}`}
                    />
                    <div className="hidden sm:block">{it.image ? <ProductPicture src={it.image} alt="" className="size-[72px] md:size-[72px]" /> : <span aria-hidden className="block size-[72px] rounded-md bg-sunken" />}</div>
                    <div className="min-w-0 space-y-2">
                      <label htmlFor={`${id}-add-${i}`} className="block cursor-pointer pt-2.5 text-[15px] leading-[1.5] text-body">
                        <span className="font-semibold text-ink">Add as a new product.</span> Amazon calls it: {short(it.name, 140)}
                      </label>
                      {add[i]?.on ? (
                        <Field label="Name in the guide" htmlFor={`${id}-name-${i}`}>
                          <Input id={`${id}-name-${i}`} value={add[i].name} maxLength={120} onChange={(e) => setAdd((a) => ({ ...a, [i]: { ...a[i], name: e.target.value } }))} />
                        </Field>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
              {adding.length ? (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Field label="Put the new products in" htmlFor={`${id}-target`}>
                    <NativeSelect id={`${id}-target`} value={target} onChange={(e) => setTarget(e.target.value)}>
                      {sections.map((sec, i) => (
                        <option key={i} value={String(i)}>
                          Part {i + 1}
                          {sec.heading.trim() ? `: ${short(sec.heading, 50)}` : ""}
                        </option>
                      ))}
                      <option value="new">A new part</option>
                    </NativeSelect>
                  </Field>
                  {target === "new" ? (
                    <Field label="Heading of the new part" htmlFor={`${id}-heading`}>
                      <Input id={`${id}-heading`} value={newHeading} maxLength={120} onChange={(e) => setNewHeading(e.target.value)} />
                    </Field>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {(parsed.title && titleEmpty) || (parsed.source && linkEmpty) ? (
            <div className="space-y-1">
              {parsed.title && titleEmpty ? (
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[16px] text-ink">
                  <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={useTitle} onChange={(e) => setUseTitle(e.target.checked)} />
                  <span>Use “{short(parsed.title, 80)}” as the collection’s title</span>
                </label>
              ) : null}
              {parsed.source && linkEmpty ? (
                <>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[16px] text-ink">
                    <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={useLink} onChange={(e) => setUseLink(e.target.checked)} />
                    <span>Fill “Amazon list link” with the page you copied from</span>
                  </label>
                  <p className="pl-8 text-[15px] leading-[1.55] break-words text-muted">{parsed.source} Check it before you save: the link clients need is the share link Amazon gives you for the list. If this is not that one, paste the share link in its place.</p>
                </>
              ) : null}
            </div>
          ) : null}

          {tooMany || splits ? (
            <p role="status" data-import-room className="flex gap-3 rounded-md bg-sunken p-4 text-[16px] leading-[1.55] text-ink">
              <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75]" />
              <span>
                {tooMany
                  ? `${adding.length} new products are ticked, and this guide has room for ${room} more. A guide holds up to ${MAX_PARTS} parts of ${MAX_PART_PRODUCTS} products. Untick some, or put the rest in another collection.`
                  : `A part holds up to ${MAX_PART_PRODUCTS} products, so the rest go in new parts right after it, with the same heading and a number.`}
              </span>
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" onClick={apply} disabled={tooMany || (!linking && !adding.length)}>
              Fill the form with these
            </Button>
            <Button type="button" variant="secondary" onClick={() => setParsed(null)}>
              Cancel
            </Button>
            <p className="text-[15px] text-muted">
              {plural(linking, "product", "products")} to link{adding.length ? `, ${adding.length} to add` : ""}.
            </p>
          </div>
        </div>
      )}
    </Fold>
  );
}

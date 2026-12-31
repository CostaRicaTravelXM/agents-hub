"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ArrowDown, ArrowUp, GripVertical, Lock, RotateCcw, Trash2 } from "lucide-react";
import { saveHomeRightBanner, saveHomeSections, saveHomeTopBanner } from "@/app/actions/home-admin";
import { Button } from "@/components/ui/button";
import { Field, Input, Switch } from "@/components/ui/form";
import { Help } from "@/components/ui/help";
import { Editor, Fold } from "@/components/admin/editor";
import { Panel } from "@/components/admin/ui";
import { Uploader } from "@/components/admin/uploader";
import { useCan } from "@/components/admin/permissions";
import {
  BANNER_SPECS,
  MAX_SLIDES,
  SLIDE_SECONDS,
  clickKey,
  defaultSections,
  homeSectionDef,
  isDefaultSections,
  moveItem,
  moveSection,
  type BannerSlot,
  type HomeBanner,
  type HomeCarousel,
  type HomeSection,
  type HomeSectionId,
} from "@/lib/hub/home";
import type { Saved } from "@/lib/hub/stale-save";
import { mediaUrl } from "@/lib/media";
import { cn, formatShortDate } from "@/lib/utils";

/** The one line the design team needs: the size, the part that is never cut, the file. */
function SizeLine({ slot }: { slot: BannerSlot }) {
  const s = BANNER_SPECS[slot];
  return (
    <p data-banner-size={slot} className="text-[15px] text-muted">
      {s.width} × {s.height} px. Keep the important part in the middle {s.safeWidth} × {s.safeHeight}. JPG, PNG or WebP up to 40 MB.
    </p>
  );
}

const clicksText = (n: number) => `Clicks: ${n.toLocaleString("en-US")}`;

/* ---------------------------------------------------------------- the top banner's slides */
type SlideRow = { id: number; image_key: string; link: string; until: string };

const toRows = (carousel: HomeCarousel): SlideRow[] => carousel.slides.map((s, id) => ({ id, image_key: s.image_key, link: s.link ?? "", until: s.until ?? "" }));

function Slides({
  rows,
  setRows,
  seconds,
  setSeconds,
  clicks,
  today,
}: {
  rows: SlideRow[];
  setRows: React.Dispatch<React.SetStateAction<SlideRow[]>>;
  seconds: string;
  setSeconds: (v: string) => void;
  clicks: Record<string, number>;
  today: string;
}) {
  const canSave = useCan("update");
  const [said, setSaid] = useState("");
  const [dragged, setDragged] = useState<number | null>(null);
  const nextId = useRef(rows.length);
  const list = useRef<HTMLOListElement>(null);
  // After a move the same button is focused again, so the next press goes on moving the same slide.
  const refocus = useRef<string | null>(null);

  useEffect(() => {
    const want = refocus.current;
    if (!want) return;
    refocus.current = null;
    list.current?.querySelector<HTMLButtonElement>(`[data-move-slide="${want}"]`)?.focus();
  }, [rows]);

  const full = rows.length >= MAX_SLIDES;
  const edit = (id: number, values: Partial<SlideRow>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...values } : r)));

  const move = (id: number, step: -1 | 1) => {
    const from = rows.findIndex((r) => r.id === id);
    const next = moveItem(rows, from, from + step);
    if (next === rows) return;
    refocus.current = `${id}:${step}`;
    setRows(next);
    setSaid(`Slide moved ${step < 0 ? "up" : "down"}. Now number ${from + step + 1} of ${rows.length}.`);
  };

  /**
   * Dragging by the handle, with a mouse or a finger. The row changes places with its
   * neighbour when the pointer passes the middle of that neighbour, one step at a time,
   * so the list is always in the order it will be saved in.
   */
  const drag = (e: React.PointerEvent, id: number) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    setDragged(id);
    const onMove = (ev: PointerEvent) => {
      const items = [...(list.current?.querySelectorAll<HTMLElement>("[data-slide-row]") ?? [])];
      const from = items.findIndex((el) => el.dataset.slideRow === String(id));
      if (from < 0) return;
      const middle = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      };
      const to = from < items.length - 1 && ev.clientY > middle(items[from + 1]) ? from + 1 : from > 0 && ev.clientY < middle(items[from - 1]) ? from - 1 : from;
      // Only from the order this was measured on: two moves before the next paint count once.
      if (to !== from) setRows((rs) => (rs[from]?.id === id ? moveItem(rs, from, to) : rs));
    };
    const onEnd = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      setDragged(null);
      const place = [...(list.current?.querySelectorAll<HTMLElement>("[data-slide-row]") ?? [])].findIndex((el) => el.dataset.slideRow === String(id));
      if (place >= 0) setSaid(`Slide dropped at number ${place + 1}.`);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  };

  return (
    <Panel tour="home-top-banner" title="Top banner slides">
      <div data-banner-form="top" className="-mt-3">
        <SizeLine slot="top" />

        {rows.length ? (
          <ol ref={list} data-home-slides className="mt-4 divide-y divide-line border-y border-line">
            {rows.map((s, i) => {
              const n = i + 1;
              const url = mediaUrl(s.image_key);
              const ended = Boolean(s.until) && s.until < today;
              return (
                <li
                  key={s.id}
                  data-slide-row={s.id}
                  aria-label={`Slide ${n}`}
                  className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 py-4 transition-[background-color,box-shadow] duration-120 ease-standard", dragged === s.id && "relative z-10 rounded-md bg-sunken shadow-raised")}
                >
                  <div className="flex shrink-0 items-center gap-2">
                    {canSave ? (
                      // For the mouse and the finger. The keyboard has "Move up" and "Move down".
                      <span
                        data-drag-handle
                        aria-hidden
                        title="Drag to change the order"
                        onPointerDown={(e) => drag(e, s.id)}
                        className={cn("grid size-11 touch-none place-items-center rounded-md text-muted select-none hover:bg-sunken hover:text-ink", dragged === s.id ? "cursor-grabbing" : "cursor-grab")}
                      >
                        <GripVertical className="size-5 stroke-[1.75]" />
                      </span>
                    ) : null}
                    <span aria-hidden className="grid size-9 place-items-center rounded-pill bg-sunken font-ui text-[15px] font-semibold text-ink tabular-nums">
                      {n}
                    </span>
                    <span className="relative block aspect-[4/1] w-40 overflow-hidden rounded-md bg-sunken">
                      {url ? <Image src={url} alt="" fill sizes="160px" draggable={false} className="object-cover object-center" /> : null}
                    </span>
                  </div>
                  <div className="grid min-w-[240px] flex-1 gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
                    <Field label="Link" htmlFor={`home-slide-${s.id}-link`} optional>
                      <Input
                        id={`home-slide-${s.id}-link`}
                        aria-label={`Link for slide ${n}`}
                        value={s.link}
                        onChange={(e) => edit(s.id, { link: e.target.value })}
                        maxLength={500}
                        placeholder="/offers"
                        autoComplete="off"
                      />
                    </Field>
                    <Field label="Show until" htmlFor={`home-slide-${s.id}-until`} optional>
                      <Input id={`home-slide-${s.id}-until`} aria-label={`Show slide ${n} until`} type="date" value={s.until} onChange={(e) => edit(s.id, { until: e.target.value })} />
                    </Field>
                  </div>
                  <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <p className="text-[15px] text-muted">
                      <span data-slide-clicks>{clicksText(clicks[clickKey("top", s.image_key)] ?? 0)}</span>
                      {ended ? (
                        <span data-slide-ended className="ml-3 font-semibold text-danger">
                          Ended {formatShortDate(s.until)}. Advisors no longer see it.
                        </span>
                      ) : null}
                    </p>
                    {canSave ? (
                      <div className="flex flex-wrap gap-2">
                        {/* aria-disabled, not disabled: the button keeps the focus when its slide reaches the end of the list. */}
                        <Button type="button" variant="secondary" size="sm" data-move-slide={`${s.id}:-1`} aria-disabled={i === 0 || undefined} aria-label={`Move slide ${n} up`} onClick={() => move(s.id, -1)}>
                          <ArrowUp aria-hidden /> Move up
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          data-move-slide={`${s.id}:1`}
                          aria-disabled={i === rows.length - 1 || undefined}
                          aria-label={`Move slide ${n} down`}
                          onClick={() => move(s.id, 1)}
                        >
                          <ArrowDown aria-hidden /> Move down
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Remove slide ${n}`}
                          onClick={() => {
                            setRows((rs) => rs.filter((r) => r.id !== s.id));
                            setSaid(`Slide ${n} removed. Save to take it off Home.`);
                          }}
                        >
                          <Trash2 aria-hidden /> Remove
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <p data-no-slides className="mt-4 rounded-md bg-sunken p-4 text-[15px] text-body">
            No slides yet, so Home has no top banner.
          </p>
        )}
        <p aria-live="polite" className="sr-only">
          {said}
        </p>

        {canSave ? (
          full ? (
            <p data-slides-full className="mt-5 text-[15px] text-body">
              {MAX_SLIDES} slides is the most. Remove one to add another.
            </p>
          ) : (
            <Uploader
              kind="banner"
              scope="home"
              label="Add a slide"
              hint="JPG, PNG or WebP, up to 40 MB. The Hub makes it lighter for you."
              className="mt-5"
              onUploaded={(u) => {
                setRows((rs) => (rs.length >= MAX_SLIDES ? rs : [...rs, { id: nextId.current++, image_key: u.key, link: "", until: "" }]));
                setSaid("Slide added at the end. Save to show it on Home.");
              }}
            />
          )
        ) : null}

        <Field label="Seconds per slide" htmlFor="home-slide-seconds" hint={`From ${SLIDE_SECONDS.min} to ${SLIDE_SECONDS.max}.`} className="mt-6 max-w-[220px]">
          <Input
            id="home-slide-seconds"
            type="number"
            inputMode="numeric"
            min={SLIDE_SECONDS.min}
            max={SLIDE_SECONDS.max}
            step={1}
            value={seconds}
            onChange={(e) => setSeconds(e.target.value)}
          />
        </Field>
      </div>
    </Panel>
  );
}

/* ---------------------------------------------------------------- the right banner */
function RightBanner({ image, setImage, link, setLink, clicks }: { image: string | null; setImage: (key: string | null) => void; link: string; setLink: (v: string) => void; clicks: Record<string, number> }) {
  const url = mediaUrl(image);
  // Closed: most of the time only the top banner and the order change.
  return (
    <Fold data-banner-form="right" label={<h2>Right banner</h2>} note={`${image ? "Has a picture" : "No picture yet"}. It shows on computer screens only.`} className="bg-card">
      <SizeLine slot="right" />
      <div className="grid gap-6 md:grid-cols-[160px_minmax(0,1fr)]">
        <div className="relative aspect-[1/3] w-full max-w-[160px] overflow-hidden rounded-lg bg-sunken">
          {url ? (
            <Image src={url} alt="" fill sizes="160px" className="object-cover object-center" />
          ) : (
            <div className="xm-photo-slot absolute inset-0">
              <span className="xm-photo-slot__label">No picture</span>
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-5">
          <Uploader
            kind="banner"
            scope="home"
            label="Picture"
            hint="JPG, PNG or WebP, up to 40 MB. The Hub makes it lighter for you."
            current={image ? { name: image.split("/").pop() ?? "banner" } : null}
            onUploaded={(u) => setImage(u.key)}
            // No picture, no banner: there is nothing else to switch off.
            onClear={() => setImage(null)}
          />
          <Field label="Link" htmlFor="home-right-link" optional>
            <Input id="home-right-link" value={link} onChange={(e) => setLink(e.target.value)} maxLength={500} placeholder="/offers" autoComplete="off" />
          </Field>
          {image ? (
            <p data-banner-clicks className="text-[15px] text-muted">
              {clicksText(clicks[clickKey("right", image)] ?? 0)}
            </p>
          ) : null}
        </div>
      </div>
    </Fold>
  );
}

/* ---------------------------------------------------------------- the sections */
function Sections({ sections, setSections }: { sections: HomeSection[]; setSections: React.Dispatch<React.SetStateAction<HomeSection[]>> }) {
  const canSave = useCan("update");
  const [said, setSaid] = useState("");
  // After a move the same button is focused again, so the next press goes on moving the same section.
  const refocus = useRef<{ id: HomeSectionId; step: -1 | 1 } | null>(null);
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const want = refocus.current;
    if (!want) return;
    refocus.current = null;
    list.current?.querySelector<HTMLButtonElement>(`[data-move="${want.id}:${want.step}"]`)?.focus();
  }, [sections]);

  const move = (id: HomeSectionId, step: -1 | 1) => {
    const next = moveSection(sections, id, step);
    if (next === sections) return;
    refocus.current = { id, step };
    setSections(next);
    // The greeting is number 1, so the first section here is number 2.
    setSaid(`${homeSectionDef(id).label} moved ${step < 0 ? "up" : "down"}. Now number ${next.findIndex((s) => s.id === id) + 2} of ${next.length + 1}.`);
  };

  const toggle = (id: HomeSectionId, visible: boolean) => {
    setSections((list) => list.map((s) => (s.id === id ? { ...s, visible } : s)));
    setSaid(`${homeSectionDef(id).label} ${visible ? "will show on Home" : "will be hidden from Home"}.`);
  };

  return (
    <Panel
      tour="home-sections"
      title="Sections on Home"
      description="What advisors see, and in what order."
      actions={
        <Help about="Sections on Home">
          The standard layout puts quotes first: the quote card, the advisor’s quotes, learning, the module tiles, FAM trips, then offers. A section with nothing to show, for example no current offers, hides itself.
        </Help>
      }
    >
      <ol ref={list} data-home-sections className="divide-y divide-line border-y border-line">
        <li className="flex min-h-16 items-center gap-4 py-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-pill bg-sunken font-ui text-[15px] font-semibold text-ink tabular-nums">
            1
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-ui text-[16px] font-semibold text-ink">Greeting</p>
            <p className="text-[15px] text-muted">“Hi” and the advisor’s name. Always first, always showing.</p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[15px] text-muted">
            <Lock aria-hidden className="size-4 stroke-[1.75]" /> Fixed
          </span>
        </li>
        {sections.map((s, i) => {
          const def = homeSectionDef(s.id);
          const first = i === 0;
          const last = i === sections.length - 1;
          return (
            <li key={s.id} data-section={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-3">
              <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-pill bg-sunken font-ui text-[15px] font-semibold text-ink tabular-nums">
                {i + 2}
              </span>
              <div className="min-w-[200px] flex-1">
                <p className={cn("font-ui text-[16px] font-semibold", s.visible ? "text-ink" : "text-muted")}>{def.label}</p>
                <p className="text-[15px] text-muted">{def.hint}</p>
              </div>
              <label className="flex min-h-11 shrink-0 cursor-pointer items-center gap-2.5">
                <Switch checked={s.visible} onCheckedChange={(v) => toggle(s.id, v)} aria-label={`Show ${def.label} on Home`} />
                <span aria-hidden className="w-[62px] text-[15px] text-body">
                  {s.visible ? "Showing" : "Hidden"}
                </span>
              </label>
              <div className="flex shrink-0 gap-2">
                {/* aria-disabled, not disabled: the button keeps the focus when its section reaches the end of the list. */}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-move={`${s.id}:-1`}
                  aria-disabled={first || undefined}
                  aria-label={`Move ${def.label} up`}
                  onClick={() => move(s.id, -1)}
                >
                  <ArrowUp aria-hidden /> Move up
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-move={`${s.id}:1`}
                  aria-disabled={last || undefined}
                  aria-label={`Move ${def.label} down`}
                  onClick={() => move(s.id, 1)}
                >
                  <ArrowDown aria-hidden /> Move down
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
      <p aria-live="polite" className="sr-only">
        {said}
      </p>

      {canSave ? (
        <Button
          type="button"
          variant="ghost"
          className="mt-4"
          disabled={isDefaultSections(sections)}
          onClick={() => {
            setSections(defaultSections());
            setSaid("The standard layout is back. Save to show it on Home.");
          }}
        >
          <RotateCcw aria-hidden /> Back to the standard layout
        </Button>
      ) : null}
    </Panel>
  );
}

export function HomeEditor({
  top,
  right,
  sections,
  clicks,
  today,
}: {
  top: HomeCarousel;
  right: HomeBanner;
  sections: HomeSection[];
  /** Clicks on each banner picture, all time, keyed by clickKey(). */
  clicks: Record<string, number>;
  /** Today in Costa Rica (YYYY-MM-DD), to mark a slide whose "Show until" day has passed. */
  today: string;
}) {
  const [rows, setRows] = useState(() => toRows(top));
  const [seconds, setSeconds] = useState(String(top.seconds));
  const [image, setImage] = useState(right.image_key);
  const [link, setLink] = useState(right.link ?? "");
  const [order, setOrder] = useState(sections);

  const values = {
    top: { seconds: seconds.trim() === "" ? NaN : Number(seconds), slides: rows.map((s) => ({ image_key: s.image_key, link: s.link.trim() || null, until: s.until || null })) },
    right: { image_key: image, link: link.trim() || null },
    sections: order,
  };
  // Each part is stored on its own: only what changed is sent, so two people can work on two parts.
  const sent = useRef(values);
  // And each part goes with how it was when this form last knew it, so nobody's newer work is replaced.
  const known = useRef({ top, right, sections });
  const save = async (v: typeof values): Promise<Saved> => {
    const parts = [
      ["top", () => saveHomeTopBanner(v.top, known.current.top)],
      ["right", () => saveHomeRightBanner(v.right, known.current.right)],
      ["sections", () => saveHomeSections(v.sections, known.current.sections)],
    ] as const;
    for (const [part, send] of parts) {
      if (JSON.stringify(v[part]) === JSON.stringify(sent.current[part])) continue;
      const r = await send();
      if (!r.ok) return { ok: false, error: r.error, field: r.field, stale: r.stale };
      sent.current = { ...sent.current, [part]: v[part] };
      known.current = { ...known.current, [part]: r.data };
    }
    return { ok: true };
  };

  return (
    <Editor
      values={values}
      save={save}
      saveLabel="Save Home"
      done="Saved. Advisors see it on Home now."
      idOf={(name) => (name === "seconds" ? "home-slide-seconds" : name === "link" ? "home-right-link" : `home-slide-${rows[Number(name.split(".")[1])]?.id}-${name.split(".")[2]}`)}
      className="space-y-6"
    >
      <Slides rows={rows} setRows={setRows} seconds={seconds} setSeconds={setSeconds} clicks={clicks} today={today} />
      <Sections sections={order} setSections={setOrder} />
      <RightBanner image={image} setImage={setImage} link={link} setLink={setLink} clicks={clicks} />
    </Editor>
  );
}

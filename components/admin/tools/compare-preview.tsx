"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Dialog as RDialog } from "radix-ui";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { IconButton } from "@/components/ui/button";
import { percentSaved } from "@/lib/tools/format";
import { openPreview, type PreviewSession } from "@/lib/tools/pdf/preview";
import type { Job } from "@/lib/tools/pdf/types";
import { cn, formatBytes } from "@/lib/utils";

type Zoom = "fit" | 1 | 2 | 4;
const ZOOMS: { value: Zoom; label: string }[] = [
  { value: "fit", label: "Fit" },
  { value: 1, label: "100%" },
  { value: 2, label: "200%" },
  { value: 4, label: "400%" },
];

/**
 * Before and after, at the same size, on the same screen.
 *
 * "Smaller but it still looks right" is a claim people should be able to check for
 * themselves. Checking it properly means every page and close enough to see the pixels, so
 * this fills the screen, pages through the document, zooms, and scrolls both sides together.
 */
export function ComparePreview({ job, onClose }: { job: Job; onClose: () => void }) {
  const [sessions, setSessions] = useState<{ before: PreviewSession; after: PreviewSession }>();
  const [pageCount, setPageCount] = useState(0);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState<Zoom>("fit");
  const [images, setImages] = useState<{ before?: string; after?: string }>({});
  const [cssWidth, setCssWidth] = useState(0);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);

  const paneA = useRef<HTMLDivElement>(null);
  const paneB = useRef<HTMLDivElement>(null);
  const paneWidth = useRef(0);
  const syncing = useRef(false);

  // Open both documents once.
  useEffect(() => {
    let live = true;
    let opened: { before: PreviewSession; after: PreviewSession } | undefined;
    (async () => {
      try {
        const before = await openPreview(job.file);
        if (!live) return void before.destroy();
        const after = await openPreview(job.result!.blob);
        if (!live) return void (before.destroy(), after.destroy());
        opened = { before, after };
        setSessions(opened);
        setPageCount(Math.min(before.numPages, after.numPages));
      } catch {
        if (live) {
          setFailed(true);
          setBusy(false);
        }
      }
    })();
    return () => {
      live = false;
      opened?.before.destroy();
      opened?.after.destroy();
    };
  }, [job]);

  // Measure the pane so "Fit" means something.
  useLayoutEffect(() => {
    const measure = () => {
      const width = paneA.current?.clientWidth ?? 0;
      if (width > 0) paneWidth.current = width;
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [sessions]);

  // Render the current page at the current zoom.
  useEffect(() => {
    if (!sessions) return;
    let live = true;
    // The page or zoom changed: say so until the new render is in.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBusy(true);
    (async () => {
      try {
        const { cssWidth: naturalWidth } = await sessions.before.size(page);
        const target = zoom === "fit" ? Math.max(320, paneWidth.current || 640) : naturalWidth * zoom;
        // At device resolution, so a 200% view shows real pixels and not a stretched thumbnail.
        const pixels = Math.round(target * Math.min(2, window.devicePixelRatio || 1));
        const before = await sessions.before.render(page, pixels);
        if (!live) return;
        setImages({ before, after: undefined });
        const after = await sessions.after.render(page, pixels);
        if (!live) return;
        setCssWidth(target);
        setImages({ before, after });
      } catch {
        if (live) setFailed(true);
      } finally {
        if (live) setBusy(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [sessions, page, zoom]);

  // Keep both panes looking at the same place.
  const mirror = useCallback((from: HTMLDivElement | null, to: HTMLDivElement | null) => {
    if (!from || !to || syncing.current) return;
    syncing.current = true;
    to.scrollTop = from.scrollTop;
    to.scrollLeft = from.scrollLeft;
    // Released on the next frame so the scroll event this causes does not bounce back.
    requestAnimationFrame(() => {
      syncing.current = false;
    });
  }, []);

  const step = useCallback((delta: number) => setPage((p) => Math.max(1, Math.min(pageCount || 1, p + delta))), [pageCount]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === "PageDown") step(1);
      if (e.key === "ArrowLeft" || e.key === "PageUp") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  const after = job.result!;

  return (
    <RDialog.Root open onOpenChange={(open) => (open ? null : onClose())}>
      <RDialog.Portal>
        <RDialog.Overlay className="xm-scrim fixed inset-0 z-50" />
        <RDialog.Content className="fixed inset-2 z-50 flex flex-col overflow-hidden rounded-lg bg-card shadow-raised outline-none md:inset-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-3">
            <div className="min-w-0 flex-1">
              <RDialog.Title className="truncate font-ui text-[18px] font-semibold text-ink" title={job.name}>
                {job.name}
              </RDialog.Title>
              <RDialog.Description className="truncate text-[15px] text-muted">
                {formatBytes(job.originalSize)} to {formatBytes(after.size)}, {percentSaved(job.originalSize, after.size)}% smaller. Both sides scroll together.
              </RDialog.Description>
            </div>

            {pageCount > 1 ? (
              <div className="flex items-center gap-1">
                <IconButton aria-label="Previous page" onClick={() => step(-1)} disabled={page <= 1}>
                  <ChevronLeft aria-hidden />
                </IconButton>
                <span className="min-w-24 text-center text-[15px] text-body">
                  Page {page} of {pageCount}
                </span>
                <IconButton aria-label="Next page" onClick={() => step(1)} disabled={page >= pageCount}>
                  <ChevronRight aria-hidden />
                </IconButton>
              </div>
            ) : null}

            <div className="flex items-center gap-1 rounded-pill bg-sunken p-1" role="group" aria-label="Zoom">
              {ZOOMS.map((option) => (
                <button
                  key={String(option.value)}
                  type="button"
                  onClick={() => setZoom(option.value)}
                  aria-pressed={zoom === option.value}
                  className={cn(
                    "h-9 min-w-11 rounded-pill px-3 font-ui text-[15px] font-semibold transition-colors duration-120 ease-standard",
                    zoom === option.value ? "bg-ink text-white" : "text-ink hover:bg-line",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <RDialog.Close aria-label="Close" className="grid size-11 shrink-0 place-items-center rounded-pill bg-sunken text-ink transition-colors duration-120 ease-standard hover:bg-line">
              <X className="size-5 stroke-[1.75]" aria-hidden />
            </RDialog.Close>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-2 gap-px bg-line md:grid-cols-2 md:grid-rows-1">
            <Pane ref={paneA} label="Before" size={formatBytes(job.originalSize)} src={images.before} cssWidth={cssWidth} zoom={zoom} failed={failed} busy={busy} page={page} onScroll={() => mirror(paneA.current, paneB.current)} />
            <Pane ref={paneB} label="After" size={formatBytes(after.size)} src={images.after} cssWidth={cssWidth} zoom={zoom} failed={failed} busy={busy} page={page} onScroll={() => mirror(paneB.current, paneA.current)} />
          </div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

function Pane({
  ref,
  label,
  size,
  src,
  cssWidth,
  zoom,
  failed,
  busy,
  page,
  onScroll,
}: {
  ref: React.RefObject<HTMLDivElement | null>;
  label: string;
  size: string;
  src?: string;
  cssWidth: number;
  zoom: Zoom;
  failed: boolean;
  busy: boolean;
  page: number;
  onScroll: () => void;
}) {
  return (
    <section className="flex min-h-0 min-w-0 flex-col bg-card">
      <div className="flex shrink-0 items-baseline justify-between gap-2 px-4 py-2">
        <span className="font-ui text-[15px] font-semibold text-ink">{label}</span>
        <span className="text-[15px] text-muted">{size}</span>
      </div>
      <div ref={ref} onScroll={onScroll} data-compare-pane={label.toLowerCase()} className="min-h-0 flex-1 overflow-auto overscroll-contain bg-sunken p-3">
        {failed ? (
          <p className="p-6 text-center text-[15px] text-muted">This file cannot be previewed here. The download is not affected.</p>
        ) : src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={`${label}: page ${page}`} className="mx-auto block bg-white shadow-card" style={zoom === "fit" ? { width: "100%" } : { width: cssWidth, maxWidth: "none" }} />
        ) : (
          <p className="p-6 text-center text-[15px] text-muted">{busy ? "Drawing the page…" : "Nothing to show"}</p>
        )}
      </div>
    </section>
  );
}

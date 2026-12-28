"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { LockKeyhole } from "lucide-react";
import { ComparePreview } from "@/components/admin/tools/compare-preview";
import { Dropzone } from "@/components/admin/tools/dropzone";
import { FileRow } from "@/components/admin/tools/file-row";
import { Button } from "@/components/ui/button";
import { Label, NativeSelect } from "@/components/ui/form";
import { percentSaved } from "@/lib/tools/format";
import type { Job } from "@/lib/tools/pdf/types";
import { usePdfQueue } from "@/lib/tools/pdf/use-pdf-queue";
import { PRESET_LIST, SIZE_TARGETS, type PresetId } from "@/lib/tools/pdf/worker/engine/presets";
import { zipFiles } from "@/lib/tools/pdf/zip";
import { formatBytes } from "@/lib/utils";

/** Shrinks PDFs in the browser. Nothing is uploaded: the files never leave this computer. */
export function PdfOptimizer() {
  const { jobs, add, remove, clear, rerun, preset, setPreset, target, setTarget, busy } = usePdfQueue();
  const [comparing, setComparing] = useState<Job | null>(null);
  const [zipping, setZipping] = useState(false);
  const qualityId = useId();
  const targetId = useId();
  const privacyId = useId();

  const done = jobs.filter((j) => j.status === "done" && j.result);
  const totals = useMemo(
    () => ({ before: done.reduce((s, j) => s + j.originalSize, 0), after: done.reduce((s, j) => s + (j.result?.size ?? 0), 0) }),
    [done],
  );

  // Changing a setting runs the list again, so the choice shows at once instead of
  // applying only to whatever is dropped next.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    rerun();
  }, [preset, target, rerun]);

  const downloadAll = async () => {
    setZipping(true);
    try {
      const blob = await zipFiles(done.map((j) => ({ name: j.name, blob: j.result!.blob })));
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "optimized-pdfs.zip";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } finally {
      setZipping(false);
    }
  };

  const hasJobs = jobs.length > 0;

  return (
    <div className="max-w-4xl">
      <Dropzone
        onFiles={add}
        compact={hasJobs}
        accept="application/pdf,.pdf"
        title="Drop your PDFs here"
        compactTitle="Add more PDFs"
        hint="Or select this box to choose files. They start shrinking straight away."
      />

      {hasJobs ? (
        <section className="mt-6" aria-label="Your files">
          <div className="mb-4 flex flex-wrap items-end gap-4">
            <div className="w-full space-y-2 sm:w-96">
              <Label htmlFor={qualityId}>Quality</Label>
              <NativeSelect id={qualityId} value={preset} disabled={busy} onChange={(e) => setPreset(e.target.value as PresetId)}>
                {PRESET_LIST.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}: {p.hint.toLowerCase()}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="w-full space-y-2 sm:w-56">
              <Label htmlFor={targetId}>Must fit in</Label>
              <NativeSelect id={targetId} value={target} disabled={busy} onChange={(e) => setTarget(e.target.value)}>
                {SIZE_TARGETS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <Button variant="ghost" size="sm" className="sm:ml-auto" onClick={clear}>
              Clear all
            </Button>
          </div>

          <ul className="flex flex-col gap-3">
            {jobs.map((job) => (
              <FileRow key={job.id} job={job} onRemove={remove} onCompare={setComparing} />
            ))}
          </ul>
        </section>
      ) : null}

      {/* Always in view, with or without files: people ask this before they trust a tool with a client's itinerary. */}
      <section aria-labelledby={privacyId} data-tour="tool-note" className="mt-6 flex items-start gap-3 rounded-lg bg-sunken px-5 py-4">
        <LockKeyhole aria-hidden className="mt-0.5 size-6 shrink-0 stroke-[1.75] text-ink" />
        <div>
          <h2 id={privacyId} className="text-[16px] font-semibold text-ink">
            Your PDFs stay on your computer
          </h2>
          <p className="mt-1 text-[15px] text-muted">
            The work is done here, by your own browser. Your files are not uploaded or saved anywhere, so TravelXM never receives them and cannot see what you optimize.
          </p>
        </div>
      </section>

      {/* Progress in words for screen readers, which cannot watch a bar move. */}
      <p aria-live="polite" className="sr-only">
        {busy ? `Working. ${done.length} of ${jobs.length} files finished.` : done.length > 0 ? `All done. ${done.length} files ready to download.` : ""}
      </p>

      {done.length > 1 ? (
        <div className="z-30 mt-6 flex lg:sticky lg:bottom-4 flex-wrap items-center justify-between gap-4 rounded-lg bg-card px-5 py-4 shadow-raised">
          <div className="min-w-0">
            <p className="font-ui text-[16px] font-semibold text-ink">
              {done.length} files ready, {percentSaved(totals.before, totals.after)}% smaller
            </p>
            <p className="text-[15px] text-muted">
              {formatBytes(totals.before)} to {formatBytes(totals.after)}
            </p>
          </div>
          <Button onClick={downloadAll} loading={zipping}>
            Download all as a .zip
          </Button>
        </div>
      ) : null}

      {comparing ? <ComparePreview job={comparing} onClose={() => setComparing(null)} /> : null}
    </div>
  );
}

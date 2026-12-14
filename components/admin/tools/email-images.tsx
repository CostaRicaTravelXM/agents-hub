"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Dropzone } from "@/components/admin/tools/dropzone";
import { UploadRow } from "@/components/admin/tools/upload-row";
import { Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect } from "@/components/ui/form";
import { notify } from "@/components/ui/toast";
import { percentSaved } from "@/lib/tools/format";
import { ArchiveError, contentTypeFor, parseArchive, rebuildZip, rewriteHtml, slugify, type ParsedArchive } from "@/lib/tools/email/zip";
import { DEFAULT_OPTIONS, formatLabel, isAnimatedGif, isEmailSafeType, optimizeImages, type OptimizedImage, type OptimizeOptions } from "@/lib/tools/email/optimize";
import { presign, uploadAll, UploadError, type UploadItem, type UploadProgress } from "@/lib/tools/email/upload";
import { formatBytes } from "@/lib/utils";

/** Above this, an image is worth a second look before it goes into an email. */
const HEAVY_IMAGE_BYTES = 400 * 1024;

const MAX_EDGE_CHOICES = [
  { value: 800, label: "800 pixels" },
  { value: 1200, label: "1200 pixels (recommended)" },
  { value: 1600, label: "1600 pixels" },
  { value: 100000, label: "Keep the original size" },
];

const QUALITY_CHOICES = [
  { value: 0.92, label: "High: larger files" },
  { value: 0.85, label: "Standard (recommended)" },
  { value: 0.75, label: "Lower: smaller files" },
];

/** How many converted file names the notice lists before summarising the rest. */
const CONVERSION_LIST_LIMIT = 8;

type Finished = {
  html: string;
  replaced: number;
  missed: string[];
  urls: { path: string; url: string }[];
  failed: number;
  /** Images that were not JPG or PNG and could not be converted, so were never uploaded. */
  unconverted: { path: string; reason: string }[];
};

type Phase = "idle" | "parsed" | "optimizing" | "uploading" | "done";

/**
 * Takes the .zip an email builder exports, hosts its images, and gives back the HTML
 * pointing at them, so the email no longer needs its images folder.
 */
export function EmailImages() {
  const [archive, setArchive] = useState<ParsedArchive | null>(null);
  const [zipName, setZipName] = useState("");
  const [prefix, setPrefix] = useState("");
  const [options, setOptions] = useState<OptimizeOptions>(DEFAULT_OPTIONS);
  const [phase, setPhase] = useState<Phase>("idle");
  const [optimized, setOptimized] = useState<OptimizedImage[]>([]);
  const [optimizeCount, setOptimizeCount] = useState(0);
  const [progress, setProgress] = useState<UploadProgress[]>([]);
  const [finished, setFinished] = useState<Finished | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const widthId = useId();
  const qualityId = useId();
  const folderId = useId();

  const abort = useRef<AbortController | null>(null);
  // Thumbnails are object URLs; left to pile up across archives they keep every image in
  // memory. The ref is what gets released, the state is what the list draws from.
  const thumbnailUrls = useRef<string[]>([]);
  const [thumbnails, setThumbnails] = useState<Map<string, string>>(new Map());
  const releaseThumbnails = useCallback(() => {
    for (const url of thumbnailUrls.current) URL.revokeObjectURL(url);
    thumbnailUrls.current = [];
  }, []);
  useEffect(() => releaseThumbnails, [releaseThumbnails]);

  const reset = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    releaseThumbnails();
    setThumbnails(new Map());
    setArchive(null);
    setZipName("");
    setPrefix("");
    setPhase("idle");
    setOptimized([]);
    setProgress([]);
    setFinished(null);
    setError(null);
    setShowSource(false);
  }, [releaseThumbnails]);

  const onFiles = useCallback(
    async (files: File[]) => {
      const file = files.find((f) => /\.zip$/i.test(f.name)) ?? files[0];
      if (!file) return;
      abort.current?.abort();
      releaseThumbnails();
      setError(null);
      setFinished(null);
      setProgress([]);
      setOptimized([]);
      setShowSource(false);
      try {
        const parsed = parseArchive(new Uint8Array(await file.arrayBuffer()));
        if (parsed.images.length === 0) throw new ArchiveError("That .zip has an HTML file but no images, so there is nothing to host.");
        const urls = new Map<string, string>();
        for (const image of parsed.images) {
          urls.set(image.path, URL.createObjectURL(new Blob([image.bytes.slice() as BlobPart], { type: contentTypeFor(image.path)! })));
        }
        thumbnailUrls.current = [...urls.values()];
        setThumbnails(urls);
        setArchive(parsed);
        setZipName(file.name);
        setPrefix(slugify(file.name));
        setPhase("parsed");
      } catch (e) {
        setArchive(null);
        setPhase("idle");
        setError(e instanceof ArchiveError ? e.message : `That file could not be read: ${e instanceof Error ? e.message : "unknown error"}`);
      }
    },
    [releaseThumbnails],
  );

  const originalBytes = useMemo(() => archive?.images.reduce((sum, i) => sum + i.bytes.byteLength, 0) ?? 0, [archive]);
  const optimizedBytes = useMemo(() => optimized.reduce((sum, o) => sum + o.bytes.byteLength, 0), [optimized]);

  /** Images that are not JPG or PNG, listed before the upload so nobody is surprised. */
  const toConvert = useMemo(
    () =>
      (archive?.images ?? [])
        .map((image) => ({ image, type: contentTypeFor(image.path)! }))
        .filter(({ type }) => !isEmailSafeType(type))
        .map(({ image, type }) => ({ path: image.path, label: formatLabel(type), animated: type === "image/gif" && isAnimatedGif(image.bytes) })),
    [archive],
  );

  /** Keyed by upload path, which is not the archive path once the extension changes. */
  const byUploadPath = useMemo(() => new Map(optimized.map((o) => [o.path, o])), [optimized]);

  const run = async () => {
    if (!archive) return;
    const controller = new AbortController();
    abort.current = controller;
    setError(null);
    try {
      setPhase("optimizing");
      setOptimizeCount(0);
      const results = await optimizeImages(archive.images, options, (done) => setOptimizeCount(done));
      setOptimized(results);
      if (controller.signal.aborted) throw new UploadError("Cancelled.");

      const unconverted = results.filter((o) => o.failed).map((o) => ({ path: o.originalPath, reason: o.failed! }));
      const items: UploadItem[] = results.filter((o) => !o.failed).map((o) => ({ path: o.path, bytes: o.bytes, contentType: o.contentType }));
      if (items.length === 0) {
        throw new UploadError("None of the images could be converted to JPG or PNG. Save them as JPG or PNG in your email builder and export again.");
      }

      setPhase("uploading");
      setProgress(items.map((i) => ({ path: i.path, state: "waiting", fraction: 0 })));
      const urls = await presign(prefix.trim() || "email", items, controller.signal);
      const uploaded = await uploadAll(items, urls, setProgress, controller.signal);

      // The HTML refers to images by their original names, so map back before rewriting.
      const byOriginal = new Map<string, string>();
      for (const o of results) {
        const url = uploaded.get(o.path);
        if (url) byOriginal.set(o.originalPath, url);
      }
      const result = rewriteHtml(archive.html, byOriginal, archive.htmlPath);
      setFinished({
        html: result.html,
        replaced: result.replaced,
        // An unconverted image, or one whose upload failed, is in the archive: it just was
        // not uploaded. Each has its own message, so it is not also called missing.
        missed: result.missed.filter((m) => !results.some((o) => o.originalPath === m)),
        urls: [...byOriginal].map(([path, url]) => ({ path, url })),
        failed: items.length - uploaded.size,
        unconverted,
      });
      setPhase("done");
    } catch (e) {
      setPhase("parsed");
      setError(e instanceof Error ? e.message : "The upload could not be completed.");
    } finally {
      abort.current = null;
    }
  };

  const download = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const downloadHtml = () => {
    if (!archive || !finished) return;
    download(new Blob([finished.html], { type: "text/html;charset=utf-8" }), archive.htmlPath.split("/").pop() ?? "email.html");
  };

  const downloadZip = () => {
    if (!archive || !finished) return;
    // The archive keeps its original images: nothing points at them any more, and having the
    // untouched originals beside the rewritten HTML is worth more than the bytes saved.
    const bytes = rebuildZip(archive.entries, archive.htmlPath, finished.html);
    download(new Blob([bytes.slice() as BlobPart], { type: "application/zip" }), `${zipName.replace(/\.zip$/i, "")} (hosted).zip`);
  };

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify.success(done);
    } catch {
      notify.error("The browser would not let this page use the clipboard");
    }
  };

  const busy = phase === "optimizing" || phase === "uploading";
  const uploadedCount = progress.filter((p) => p.state === "done").length;
  const settingsLocked = busy || phase === "done";

  return (
    <div className="max-w-4xl">
      <Dropzone
        onFiles={onFiles}
        compact={phase !== "idle"}
        accept="application/zip,.zip"
        multiple={false}
        title="Drop your email .zip here"
        compactTitle="Use a different .zip"
        hint="Or select this box to choose the file. It is the export from your email builder: one .html file and an images folder."
      />

      {error ? (
        <p role="alert" className="mt-5 rounded-lg bg-sunken px-5 py-4 text-[15px] text-danger">
          {error}
        </p>
      ) : null}

      {archive ? (
        <Panel
          className="mt-6"
          title={archive.htmlPath}
          description={`${archive.images.length} ${archive.images.length === 1 ? "image" : "images"}, ${formatBytes(originalBytes)}`}
          actions={
            <Button variant="secondary" size="sm" onClick={reset} disabled={busy}>
              Start over
            </Button>
          }
        >
          {archive.otherHtml.length > 0 ? <p className="mb-4 text-[15px] text-muted">Also in the archive but left untouched: {archive.otherHtml.join(", ")}.</p> : null}

          <div className="grid gap-5 md:grid-cols-2">
            <Field label="Widest an image can be" htmlFor={widthId}>
              <NativeSelect id={widthId} value={options.maxEdge} disabled={settingsLocked} onChange={(e) => setOptions((o) => ({ ...o, maxEdge: Number(e.target.value) }))}>
                {MAX_EDGE_CHOICES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="JPG quality" htmlFor={qualityId}>
              <NativeSelect id={qualityId} value={options.quality} disabled={settingsLocked} onChange={(e) => setOptions((o) => ({ ...o, quality: Number(e.target.value) }))}>
                {QUALITY_CHOICES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field className="md:col-span-2" label="Folder for these images" htmlFor={folderId} hint="Uploading again with the same folder name replaces the images already there.">
              <Input id={folderId} value={prefix} disabled={settingsLocked} onChange={(e) => setPrefix(e.target.value)} spellCheck={false} autoComplete="off" />
            </Field>
          </div>

          <p className="mt-4 text-[15px] text-muted">
            JPG and PNG images keep their format and are only made smaller. Those are the two formats every email program shows, Outlook included, so nothing else is uploaded.
          </p>

          {toConvert.length > 0 ? (
            <div role="status" className="mt-4 rounded-lg bg-toucan/30 px-5 py-4 text-[15px] text-ink">
              <p className="font-ui font-semibold">
                {toConvert.length} {toConvert.length === 1 ? "image is" : "images are"} not JPG or PNG and will be converted
              </p>
              <p className="mt-1">Images with see-through areas become PNG, the rest become JPG. The HTML is updated to match.</p>
              <ul className="mt-2 list-disc pl-5">
                {toConvert.slice(0, CONVERSION_LIST_LIMIT).map((c) => (
                  <li key={c.path} className="break-all">
                    {c.path.split("/").pop()} ({c.label}
                    {c.animated ? ", animated: only the first frame is kept" : ""})
                  </li>
                ))}
              </ul>
              {toConvert.length > CONVERSION_LIST_LIMIT ? <p className="mt-1">and {toConvert.length - CONVERSION_LIST_LIMIT} more</p> : null}
            </div>
          ) : null}

          {phase === "parsed" ? (
            <Button className="mt-5" onClick={run}>
              Upload {archive.images.length} {archive.images.length === 1 ? "image" : "images"}
            </Button>
          ) : null}
          {phase === "optimizing" ? (
            <p className="mt-5 text-[15px] text-muted">
              Preparing image {Math.min(optimizeCount + 1, archive.images.length)} of {archive.images.length}…
            </p>
          ) : null}
        </Panel>
      ) : null}

      {progress.length > 0 ? (
        <section className="mt-6" aria-label="Images">
          <div className="mb-3 flex min-h-11 items-center justify-between gap-3">
            <h2 className="font-ui text-[18px] font-semibold text-ink">{phase === "uploading" ? `Uploading ${uploadedCount} of ${progress.length}` : "Images"}</h2>
            {busy ? (
              <Button variant="ghost" size="sm" onClick={() => abort.current?.abort()}>
                Cancel
              </Button>
            ) : null}
          </div>
          <ul className="flex flex-col gap-3">
            {progress.map((p) => {
              const image = byUploadPath.get(p.path);
              return (
                <UploadRow
                  key={p.path}
                  progress={p}
                  size={image?.bytes.byteLength ?? 0}
                  originalSize={image?.originalSize}
                  note={image?.note}
                  thumbnail={image ? thumbnails.get(image.originalPath) : undefined}
                  heavy={(image?.bytes.byteLength ?? 0) > HEAVY_IMAGE_BYTES}
                />
              );
            })}
          </ul>
        </section>
      ) : null}

      <p aria-live="polite" className="sr-only">
        {phase === "optimizing"
          ? `Preparing ${optimizeCount} of ${archive?.images.length ?? 0} images.`
          : phase === "uploading"
            ? `Uploading. ${uploadedCount} of ${progress.length} images finished.`
            : finished
              ? `Done. ${finished.replaced} image addresses updated in the HTML.`
              : ""}
      </p>

      {finished && archive ? (
        <>
          <Panel
            className="mt-6"
            title={`${progress.length - finished.failed} of ${progress.length + finished.unconverted.length} images uploaded`}
            description={`${finished.replaced} image ${finished.replaced === 1 ? "address" : "addresses"} updated in the HTML. ${formatBytes(originalBytes)} to ${formatBytes(optimizedBytes)}${
              optimizedBytes < originalBytes ? `, ${percentSaved(originalBytes, optimizedBytes)}% smaller` : ""
            }.`}
          >
            {finished.failed > 0 ? (
              <p className="mb-3 text-[15px] text-danger">
                {finished.failed} {finished.failed === 1 ? "image" : "images"} did not upload. In the HTML {finished.failed === 1 ? "it still points" : "they still point"} at the images folder. Fix what the list above says and
                upload again before sending this email.
              </p>
            ) : null}

            {finished.unconverted.length > 0 ? (
              <div className="mb-3 text-[15px] text-danger">
                <p>
                  {finished.unconverted.length === 1
                    ? "This image could not be converted to JPG or PNG, so it was not uploaded and still points at the images folder. Save it as JPG or PNG and upload again before sending the email."
                    : `${finished.unconverted.length} images could not be converted to JPG or PNG, so they were not uploaded and still point at the images folder. Save them as JPG or PNG and upload again before sending the email.`}
                </p>
                <ul className="mt-1 list-disc pl-5">
                  {finished.unconverted.map((u) => (
                    <li key={u.path} className="break-all">
                      {u.path}: {u.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {finished.missed.length > 0 ? (
              <p className="mb-3 text-[15px] break-all text-danger">The HTML mentions these files but the .zip does not have them, so they were left as they are: {finished.missed.join(", ")}.</p>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Button onClick={downloadHtml}>Download the HTML</Button>
              <Button variant="secondary" onClick={downloadZip}>
                Download the full .zip
              </Button>
              <Button variant="secondary" onClick={() => copy(finished.urls.map((u) => u.url).join("\n"), "Image addresses copied")}>
                Copy the image addresses
              </Button>
              <Button variant="secondary" aria-expanded={showSource} onClick={() => setShowSource((v) => !v)}>
                {showSource ? "Hide the HTML" : "Show the HTML"}
              </Button>
            </div>

            {showSource ? (
              <div className="mt-5">
                <Button variant="secondary" size="sm" className="mb-3" onClick={() => copy(finished.html, "HTML copied")}>
                  Copy the HTML
                </Button>
                <pre className="max-h-80 overflow-auto rounded-md border border-line bg-sunken p-4 text-[15px] leading-relaxed break-all whitespace-pre-wrap text-body">{finished.html}</pre>
              </div>
            ) : null}
          </Panel>

          <section className="mt-6" aria-label="Preview">
            <h2 className="mb-3 font-ui text-[18px] font-semibold text-ink">How the email looks with the hosted images</h2>
            {/* No scripts allowed: this is someone else's HTML, and the preview only has to show that the hosted images load. */}
            <iframe title="Email preview" srcDoc={finished.html} sandbox="" className="h-[36rem] w-full rounded-md border border-line bg-white" />
          </section>
        </>
      ) : null}
    </div>
  );
}

"use client";

import { Check, CircleAlert, Clock } from "lucide-react";
import { Badge, ProgressBar } from "@/components/ui/surface";
import { percentSaved } from "@/lib/tools/format";
import type { UploadProgress } from "@/lib/tools/email/upload";
import { formatBytes } from "@/lib/utils";

const STATUS_LABEL: Record<UploadProgress["state"], string> = { waiting: "Waiting", uploading: "Uploading", done: "Uploaded", error: "Failed" };

/** One image in the upload list: thumbnail, name, size, and where it got to. */
export function UploadRow({
  progress,
  size,
  originalSize,
  note,
  thumbnail,
  heavy,
}: {
  progress: UploadProgress;
  size: number;
  /** Size before it was prepared, when that changed it. */
  originalSize?: number;
  /** Why this image was left alone, when it was. */
  note?: string;
  thumbnail?: string;
  /** Unusually large for an email image. */
  heavy?: boolean;
}) {
  const { state, fraction, publicUrl, error, path } = progress;
  const name = path.split("/").pop() ?? path;

  return (
    <li className="flex items-center gap-3 rounded-lg bg-card p-3 shadow-card md:px-4">
      <span className="size-12 shrink-0 overflow-hidden rounded-sm bg-sunken">
        {thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumbnail} alt="" className="size-full object-cover" />
        ) : null}
      </span>

      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2">
          <span className="truncate font-ui text-[15px] font-semibold text-ink" title={path}>
            {name}
          </span>
          {heavy ? <Badge tone="warning">Large for an email</Badge> : null}
        </p>

        {state === "error" ? (
          <p className="mt-0.5 text-[15px] text-danger">{error}</p>
        ) : state === "done" && publicUrl ? (
          <a href={publicUrl} target="_blank" rel="noreferrer" className="xm-link mt-0.5 block truncate text-[15px]" title={`${publicUrl} (opens in a new tab)`}>
            {publicUrl}
          </a>
        ) : (
          <p className="mt-0.5 text-[15px] text-muted">
            {originalSize !== undefined && originalSize !== size ? (
              <>
                {formatBytes(originalSize)} to {formatBytes(size)}
                {/* A converted image can come out larger, and "0% smaller" would mislead. */}
                {size < originalSize ? `, ${percentSaved(originalSize, size)}% smaller` : null}
              </>
            ) : (
              formatBytes(size)
            )}
            {note ? ` · ${note}` : null}
          </p>
        )}

        {state === "uploading" ? <ProgressBar className="mt-2" value={Math.max(4, Math.round(fraction * 100))} label={`${name}: uploading`} /> : null}
      </div>

      <span className="flex shrink-0 items-center gap-1.5 text-[15px] text-muted [&_svg]:size-5 [&_svg]:stroke-[2]">
        {state === "done" ? <Check aria-hidden className="text-success" /> : state === "error" ? <CircleAlert aria-hidden className="text-danger" /> : state === "waiting" ? <Clock aria-hidden /> : null}
        {state === "uploading" ? `${Math.round(fraction * 100)}%` : <span className="hidden sm:inline">{STATUS_LABEL[state]}</span>}
        <span className="sr-only sm:hidden">{state === "uploading" ? "" : STATUS_LABEL[state]}</span>
      </span>
    </li>
  );
}

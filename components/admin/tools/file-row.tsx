"use client";

import { Check, CircleAlert, Download, LoaderCircle, X } from "lucide-react";
import type { Job } from "@/lib/tools/pdf/types";
import { optimizedName, percentSaved } from "@/lib/tools/format";
import { Button, IconButton } from "@/components/ui/button";
import { Badge, ProgressBar } from "@/components/ui/surface";
import { formatBytes } from "@/lib/utils";

/** One PDF in the list: its name, where it got to, and what to do with it once it is done. */
export function FileRow({ job, onRemove, onCompare }: { job: Job; onRemove: (id: string) => void; onCompare: (job: Job) => void }) {
  const done = job.status === "done" && job.result ? job.result : null;
  const failed = job.status === "failed";

  return (
    <li className="rounded-lg bg-card p-4 shadow-card md:px-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-4">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <StatusIcon status={job.status} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-ui text-[16px] font-semibold text-ink" title={job.name}>
              {job.name}
            </p>
            {done ? (
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] text-muted">
                <span>
                  {formatBytes(job.originalSize)} to <span className="font-semibold text-ink">{formatBytes(done.size)}</span>
                </span>
                <Badge tone="success">{percentSaved(job.originalSize, done.size)}% smaller</Badge>
                {done.engine === "flatten" ? <span>Flattened to fit, so the text can no longer be selected</span> : null}
              </p>
            ) : failed ? (
              <p className="mt-1 text-[15px] text-danger">{job.error?.message}</p>
            ) : (
              <p className="mt-1 text-[15px] text-muted">
                {formatBytes(job.originalSize)} · {job.phase}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {done ? (
            <>
              <Button variant="secondary" size="sm" onClick={() => onCompare(job)}>
                Compare
              </Button>
              <DownloadButton job={job} />
            </>
          ) : null}
          <IconButton aria-label={`Remove ${job.name}`} onClick={() => onRemove(job.id)}>
            <X aria-hidden />
          </IconButton>
        </div>
      </div>

      {job.status === "working" || job.status === "queued" ? (
        <ProgressBar className="mt-3" value={Math.max(3, job.progress * 100)} label={`${job.name}: ${job.phase}`} />
      ) : null}
    </li>
  );
}

function DownloadButton({ job }: { job: Job }) {
  const save = () => {
    if (!job.result) return;
    const url = URL.createObjectURL(job.result.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = optimizedName(job.name);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return (
    <Button size="sm" onClick={save}>
      <Download aria-hidden /> Download
    </Button>
  );
}

function StatusIcon({ status }: { status: Job["status"] }) {
  const base = "grid size-11 shrink-0 place-items-center rounded-pill [&_svg]:size-5 [&_svg]:stroke-[2]";
  if (status === "done") {
    return (
      <span aria-hidden className={`${base} bg-olive/15 text-ink`}>
        <Check />
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span aria-hidden className={`${base} bg-sunken text-danger`}>
        <CircleAlert />
      </span>
    );
  }
  return (
    <span aria-hidden className={`${base} bg-sunken text-muted`}>
      <LoaderCircle className="animate-spin" />
    </span>
  );
}

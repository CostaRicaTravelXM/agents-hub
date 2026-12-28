"use client";

import { useState, useTransition } from "react";
import { FileDown } from "lucide-react";
import { readFullEmail } from "@/app/actions/inbound";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { notify } from "@/components/ui/toast";
import { keepPage } from "@/lib/keep-page";
import { cn, formatBytes } from "@/lib/utils";

export type QuoteFile = { id: number; name: string; size: number };

/** Files that came with an email, to download. */
export function QuoteFiles({ files, className }: { files: QuoteFile[]; className?: string }) {
  return (
    <ul className={cn("space-y-2", className)} aria-label="Files">
      {files.map((f) => (
        <li key={f.id}>
          <a href={`/api/hub/quotes/files/${f.id}`} className="flex min-h-11 items-center gap-2 rounded-md border border-line bg-card px-3 py-2 text-[15px] text-ink transition-colors duration-120 ease-standard hover:bg-sunken">
            <FileDown aria-hidden className="size-5 shrink-0 stroke-[1.75] text-muted" />
            <span className="min-w-0 flex-1 truncate font-semibold">{f.name}</span>
            <span className="shrink-0 text-muted tabular-nums">{formatBytes(f.size)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** For the team: the email as it arrived, with everything the Hub cut from the message. */
export function FullEmail({ emailId }: { emailId: number }) {
  const [email, setEmail] = useState<{ subject: string; text: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = email ? { ok: true as const, data: email } : await keepPage(readFullEmail)(emailId);
            if (!res.ok) return void notify.error("The email did not open", { description: res.error });
            setEmail(res.data ?? null);
            setOpen(true);
          })
        }
        className="inline-flex min-h-11 items-center px-1 font-ui text-[15px] font-semibold text-link hover:text-link-hover"
      >
        {pending ? "Opening…" : "See the full email"}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent side="sheet" title={email?.subject || "No subject"} description="The whole email, as it arrived.">
          <p className="text-[16px] leading-relaxed break-words whitespace-pre-line text-body">{email?.text}</p>
        </DialogContent>
      </Dialog>
    </>
  );
}

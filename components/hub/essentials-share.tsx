"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, Copy, ExternalLink as ExternalIcon, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { notify } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

/** Puts text on the clipboard. Falls back to the old selection trick where the modern way is refused. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

// The outgoing words leave quickly and the incoming ones follow just behind, so the two never read on top of each other.
const face = "col-start-1 row-start-1 inline-flex items-center gap-2 transition-[opacity,scale] ease-standard";
const faceOn = "delay-75 duration-200";
const faceOff = "scale-95 opacity-0 duration-120";

function CopyButton({ text, label, done, variant = "secondary", onCopied }: { text: () => string; label: string; done: string; variant?: "solid" | "secondary"; onCopied?: () => void }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  return (
    <Button
      type="button"
      variant={variant}
      block
      onClick={async () => {
        if (!(await copyText(text()))) return void notify.error("Not copied", { description: "Select the text and copy it yourself." });
        setCopied(true);
        onCopied?.();
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 2400);
      }}
    >
      {/* Both states share one cell, so the button never changes size while one fades into the other. */}
      <span className="grid place-items-center">
        <span aria-hidden={copied} className={cn(face, copied ? faceOff : faceOn)}>
          <Copy aria-hidden /> {label}
        </span>
        <span aria-hidden={!copied} className={cn(face, copied ? faceOn : faceOff)}>
          <Check aria-hidden /> {done}
        </span>
      </span>
      <span aria-live="polite" className="sr-only">
        {copied ? done : ""}
      </span>
    </Button>
  );
}

/**
 * The two things an advisor does with a collection: send it to a client, or open
 * it on Amazon. "Share" copies the link straight away, then offers a ready-made
 * note to paste into an email or a chat. Nothing is sent from the Hub.
 */
export function EssentialActions({
  title,
  url,
  message,
  compact,
  className,
}: {
  title: string;
  url: string;
  /** The ready-made note, link included. The advisor can change it before copying. */
  message: string;
  /** Phone bar: both buttons side by side, shorter. */
  compact?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(message);
  // A dialog asked for from the keyboard only fades; one asked for with a tap or a click may travel.
  const [quiet, setQuiet] = useState(false);
  const lastInput = useRef<"keyboard" | "pointer">("pointer");
  useEffect(() => {
    const key = () => (lastInput.current = "keyboard");
    const pointer = () => (lastInput.current = "pointer");
    document.addEventListener("keydown", key, true);
    document.addEventListener("pointerdown", pointer, true);
    return () => {
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("pointerdown", pointer, true);
    };
  }, []);
  const change = (next: boolean) => {
    setQuiet(lastInput.current === "keyboard");
    setOpen(next);
  };
  const shareButton = useRef<HTMLButtonElement>(null);
  const linkId = useId();
  const noteId = useId();

  const share = async () => {
    const ok = await copyText(url);
    change(true);
    if (ok) notify.success("Link copied", { description: "Paste it into your email or chat." });
  };

  return (
    <>
      <div className={cn(compact ? "grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-2" : "space-y-3", className)}>
        <Button ref={shareButton} type="button" size={compact ? "md" : "lg"} block onClick={share} className={cn(compact && "px-3 text-[15px]")}>
          {compact ? null : <Send aria-hidden />} Share with a client
        </Button>
        <Button asChild variant="secondary" size={compact ? "md" : "lg"} block className={cn(compact && "px-3 text-[15px]")}>
          <a href={url} target="_blank" rel="noopener noreferrer">
            Open in Amazon
            {compact ? null : <ExternalIcon aria-hidden />}
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </Button>
      </div>

      <Dialog open={open} onOpenChange={change}>
        <DialogContent title="Share with a client" description={`${title}. Paste the link, or the ready-made message, into your email or chat.`} side="sheet"
          quiet={quiet}
          // Opened from code, so the dialog has no trigger of its own to return to.
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            shareButton.current?.focus();
          }}
        >
          <div className="space-y-6">
            <div>
              <label htmlFor={linkId} className="block font-ui text-[15px] font-semibold text-ink">
                The Amazon list link
              </label>
              <input
                id={linkId}
                readOnly
                value={url}
                onFocus={(e) => e.currentTarget.select()}
                className="mt-2 h-13 w-full rounded-md border border-control bg-sunken px-4 text-[17px] text-ink focus-visible:border-ink focus-visible:outline-none"
              />
              <div className="mt-3">
                <CopyButton text={() => url} label="Copy link" done="Link copied" />
              </div>
            </div>
            <div>
              <label htmlFor={noteId} className="block font-ui text-[15px] font-semibold text-ink">
                A message you can send
              </label>
              <p className="mt-1 text-[15px] text-muted">Change the words if you like. The link is already in it.</p>
              <textarea
                id={noteId}
                rows={9}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="mt-2 w-full rounded-md border border-control bg-card px-4 py-3 text-[17px] leading-[1.55] text-ink focus-visible:border-ink focus-visible:shadow-[0_0_0_1px_var(--xm-ink)] focus-visible:outline-none"
              />
              <div className="mt-3">
                <CopyButton text={() => note} label="Copy message" done="Message copied" variant="solid" />
              </div>
            </div>
            <p className="text-[15px] text-muted">Your client opens the list on Amazon and buys there. Nothing is sent from the Hub.</p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

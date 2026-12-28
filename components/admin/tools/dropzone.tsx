"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CloudUpload } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Where files come in. The whole window accepts a drop, not only the panel, and paste works
 * too, because "copy the file, paste it here" is how many people move things around.
 */
export function Dropzone({
  onFiles,
  compact,
  accept,
  multiple = true,
  title,
  compactTitle,
  hint,
}: {
  onFiles: (files: File[]) => void;
  /** A slim bar, once there is a list to look at instead. */
  compact: boolean;
  /** Filter for the file picker. Drops are not filtered: the caller checks what it receives. */
  accept: string;
  multiple?: boolean;
  title: string;
  compactTitle: string;
  hint: string;
}) {
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const depth = useRef(0);

  const take = useCallback(
    (list: FileList | null) => {
      if (list?.length) onFiles(Array.from(list));
    },
    [onFiles],
  );

  useEffect(() => {
    // Counting enter and leave avoids the flicker of moving between child elements.
    const onEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      depth.current += 1;
      setDragging(true);
    };
    const onLeave = () => {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    };
    const onOver = (e: DragEvent) => e.preventDefault();
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      depth.current = 0;
      setDragging(false);
      take(e.dataTransfer?.files ?? null);
    };
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length) onFiles(files);
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("paste", onPaste);
    };
  }, [take, onFiles]);

  return (
    <>
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="tool-file-input"
        onChange={(e) => {
          take(e.target.files);
          e.target.value = ""; // so the same file can be chosen twice in a row
        }}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        data-tour="tool-drop"
        className={cn(
          "flex w-full flex-col items-center gap-3 rounded-lg border-2 border-dashed px-6 text-center transition-colors duration-120 ease-standard",
          compact ? "py-6" : "py-14 md:py-20",
          dragging ? "border-primary bg-sunken" : "border-control bg-card hover:border-ink hover:bg-sunken",
        )}
      >
        <span aria-hidden className={cn("grid place-items-center rounded-pill bg-sunken text-ink", compact ? "size-11" : "size-14")}>
          <CloudUpload className={cn("stroke-[1.75]", compact ? "size-5" : "size-7")} />
        </span>
        <span className={compact ? "font-ui text-[17px] font-semibold text-ink" : "xm-subtitle-sm"}>
          {dragging ? (multiple ? "Drop them anywhere" : "Drop it anywhere") : compact ? compactTitle : title}
        </span>
        {compact ? null : <span data-tour="tool-hint" className="max-w-md text-[15px] text-muted">{hint}</span>}
      </button>
    </>
  );
}

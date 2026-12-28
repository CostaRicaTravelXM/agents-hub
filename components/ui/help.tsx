"use client";

import { Popover } from "radix-ui";
import { CircleQuestionMark } from "lucide-react";

/** The small "?" next to a title: the explanation is one press away instead of always on the page. */
export function Help({ about, children }: { about: string; children: React.ReactNode }) {
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={`Help: ${about}`}
        className="-my-2.5 grid size-11 shrink-0 place-items-center rounded-pill text-muted transition-colors duration-120 ease-standard hover:bg-sunken hover:text-ink data-[state=open]:text-ink"
      >
        <CircleQuestionMark aria-hidden className="size-5 stroke-[1.75]" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={4}
          collisionPadding={12}
          className="z-50 w-[min(340px,calc(100vw-24px))] origin-(--radix-popover-content-transform-origin) rounded-lg bg-card p-4 text-[16px] leading-relaxed text-body shadow-raised data-[state=open]:animate-[xm-pop_120ms_var(--ease-standard)]"
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

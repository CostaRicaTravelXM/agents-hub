"use client";

import { useTransition } from "react";
import { Route } from "lucide-react";
import { resetTours } from "@/app/actions/tours";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/toast";

/** "Show me around again": the person's own tours start over, from their first page. */
export function ReplayTours({ home, className }: { home: "/dashboard" | "/admin"; /** Its own look, for a menu. */ className?: string }) {
  const [pending, start] = useTransition();
  const again = () =>
    start(async () => {
      if (await resetTours().catch(() => false)) {
        // A fresh page: the tour starts even when they are already on it, and the phone's menu closes.
        window.location.assign(home);
      } else notify.error("That did not work", { description: "Please try again in a moment." });
    });
  const content = (
    <>
      <Route aria-hidden className={className ? "size-5 shrink-0 stroke-[1.75] text-muted" : undefined} /> Show me around again
    </>
  );
  return className ? (
    <button type="button" onClick={again} disabled={pending} className={className}>
      {content}
    </button>
  ) : (
    <Button variant="secondary" onClick={again} loading={pending}>
      {content}
    </Button>
  );
}

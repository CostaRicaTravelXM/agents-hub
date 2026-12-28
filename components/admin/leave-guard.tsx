"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Confirm } from "@/components/ui/overlay";

type Go = () => void;
let ask: ((go: Go) => void) | null = null;

/** For a move that is not a link, such as the search box: it waits for the answer when something here is not saved. */
export function leave(go: Go) {
  if (ask) ask(go);
  else go();
}

let reloading = false;
/** Reloads without asking: the person has just chosen it. */
export function reloadPage() {
  reloading = true;
  location.reload();
}

/** The browser's own back and forward, where it lets a page ask first (Chrome and Edge). TypeScript has no types for it yet. */
type Traverse = Event & { navigationType: string; destination: { key: string } };
type Navigation = EventTarget & { traverseTo: (key: string) => void };

/**
 * One per page. While `on`, leaving asks first: a link, the search box, back,
 * and closing or reloading the tab (there the browser asks in its own words).
 * Next has no blocker for its router, so links are caught before it sees them.
 */
export function LeaveGuard({ on, uploading }: { on: boolean; /** A file is still on its way up. */ uploading?: boolean }) {
  const router = useRouter();
  const [go, setGo] = useState<Go | null>(null);

  useEffect(() => {
    if (!on) return;
    ask = (next) => setGo(() => next);
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!reloading) e.preventDefault();
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.("a");
      if (!a?.href || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      if ((a.target && a.target !== "_self") || a.hasAttribute("download") || a.origin !== location.origin) return;
      if (a.pathname === location.pathname && a.search === location.search) return;
      e.preventDefault();
      e.stopPropagation();
      setGo(() => () => router.push(a.pathname + a.search + a.hash));
    };
    const navigation = (window as { navigation?: Navigation }).navigation;
    let leaving = false;
    const onNavigate = (event: Event) => {
      const e = event as Traverse;
      if (leaving || e.navigationType !== "traverse" || !e.cancelable) return;
      e.preventDefault();
      setGo(() => () => {
        leaving = true;
        navigation?.traverseTo(e.destination.key);
      });
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    navigation?.addEventListener("navigate", onNavigate);
    return () => {
      ask = null;
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
      navigation?.removeEventListener("navigate", onNavigate);
    };
  }, [on, router]);

  return (
    <Confirm
      open={go !== null}
      onOpenChange={(open) => !open && setGo(null)}
      title={uploading ? "A file is still uploading" : "Leave without saving?"}
      body={uploading ? "If you leave now, the file is not saved, and what you changed on this page will be lost." : "What you changed on this page will be lost."}
      cancelLabel="Stay here"
      confirmLabel="Leave without saving"
      destructive
      onConfirm={() => go?.()}
    />
  );
}

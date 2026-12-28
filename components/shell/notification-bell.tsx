"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Popover } from "radix-ui";
import { Bell, Megaphone, MessagesSquare } from "lucide-react";
import { loadNotifications, markNotificationsRead, type BellItem, type BellState } from "@/app/actions/notifications";
import { onInsert } from "@/lib/supabase/live";
import { cn, formatDate } from "@/lib/utils";

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)} d ago`;
  return formatDate(iso, { month: "short", day: "numeric" });
}

export function NotificationRow({ item, onOpen }: { item: BellItem; onOpen?: (item: BellItem) => void }) {
  const Icon = item.kind === "quote" ? MessagesSquare : item.kind === "announcement" ? Megaphone : Bell;
  const unread = !item.read_at;
  const body = (
    <>
      <span className={cn("mt-0.5 grid size-10 shrink-0 place-items-center rounded-pill", unread ? "bg-lime/20 text-ink" : "bg-sunken text-muted")}>
        <Icon aria-hidden className="size-5 stroke-[1.75]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block font-ui text-[16px] leading-snug text-ink", unread ? "font-bold" : "font-semibold")}>{item.title}</span>
        {item.body ? <span className="mt-0.5 line-clamp-2 block text-[15px] leading-snug break-words text-body">{item.body}</span> : null}
        <span className="mt-1 block text-[14px] text-muted">
          {timeAgo(item.created_at)}
          {item.updates > 1 ? ` · ${item.updates} updates` : null}
          {unread ? <span className="sr-only">, not read yet</span> : null}
        </span>
      </span>
      {unread ? <span aria-hidden className="mt-2 size-2.5 shrink-0 rounded-pill bg-primary" /> : null}
    </>
  );
  const className = "flex w-full items-start gap-3 rounded-md px-3 py-3 text-left transition-colors duration-120 ease-standard hover:bg-sunken";
  if (!item.href) {
    return (
      <button type="button" className={className} onClick={() => onOpen?.(item)}>
        {body}
      </button>
    );
  }
  if (item.href.startsWith("https://")) {
    return (
      <a href={item.href} target="_blank" rel="noopener noreferrer" className={className} onClick={() => onOpen?.(item)}>
        {body}
      </a>
    );
  }
  return (
    <Link href={item.href} className={className} onClick={() => onOpen?.(item)}>
      {body}
    </Link>
  );
}

/**
 * The bell, top right. Shows how many notifications are unread and the latest
 * ones; opening one marks it read. New ones arrive live, and the count is
 * checked again every minute in case the live connection is down.
 */
export function NotificationBell({ userId, initial, className }: { userId: string; initial: BellState; className?: string }) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [open, setOpen] = useState(false);
  // The server sends a fresh count whenever the page is refreshed (for example after
  // "Mark all as read" on the Notifications page): the bell follows it.
  const [fromServer, setFromServer] = useState(initial);
  if (fromServer !== initial) {
    setFromServer(initial);
    setState(initial);
  }

  const reload = useCallback(async () => {
    try {
      setState(await loadNotifications());
    } catch {
      // Offline or signed out: the bell keeps what it had.
    }
  }, []);

  useEffect(() => {
    const stop = onInsert("hub_notifications", `user_id=eq.${userId}`, () => void reload());
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void reload();
    }, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      stop();
    };
  }, [userId, reload]);

  const markRead = (ids?: number[]) => {
    const now = new Date().toISOString();
    setState((s) => {
      const items = s.items.map((i) => (!i.read_at && (!ids || ids.includes(i.id)) ? { ...i, read_at: now } : i));
      const cleared = ids ? s.items.filter((i) => !i.read_at && ids.includes(i.id)).length : s.unread;
      return { ...s, items, unread: Math.max(0, s.unread - cleared) };
    });
    void markNotificationsRead(ids).then(() => router.refresh());
  };

  const label = state.unread ? `Notifications, ${state.unread} not read` : "Notifications";
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          data-tour="bell"
          aria-label={label}
          className={cn(
            "relative grid size-12 place-items-center rounded-pill border border-line bg-card text-ink shadow-card transition-colors duration-120 ease-standard hover:border-ink",
            className,
          )}
        >
          <Bell aria-hidden className="size-[22px] stroke-[1.75]" />
          {state.unread ? (
            <span aria-hidden className="absolute -top-1 -right-1 grid h-[22px] min-w-[22px] place-items-center rounded-pill bg-primary px-1.5 font-ui text-[13px] leading-none font-bold text-white tabular-nums">
              {state.unread > 9 ? "9+" : state.unread}
            </span>
          ) : null}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 flex max-h-[min(560px,calc(100dvh-96px))] w-[min(400px,calc(100vw-24px))] origin-(--radix-popover-content-transform-origin) flex-col rounded-lg bg-card shadow-raised data-[state=open]:animate-[xm-pop_200ms_var(--ease-standard)]"
        >
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 className="font-ui text-[18px] font-semibold text-ink">Notifications</h2>
            {state.unread ? (
              <button type="button" onClick={() => markRead()} className="min-h-11 font-ui text-[15px] font-semibold text-link hover:text-link-hover">
                Mark all as read
              </button>
            ) : null}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-1.5" aria-live="polite">
            {state.items.length ? (
              <ul>
                {state.items.map((item) => (
                  <li key={item.id}>
                    <NotificationRow
                      item={item}
                      onOpen={(i) => {
                        if (!i.read_at) markRead([i.id]);
                        if (i.href) setOpen(false);
                      }}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-8 text-center text-[16px] text-muted">Nothing yet. News about your quotes and from TravelXM will show here.</p>
            )}
          </div>
          <div className="border-t border-line p-2">
            <Link href="/notifications" onClick={() => setOpen(false)} className="flex min-h-11 items-center justify-center rounded-md font-ui text-[16px] font-semibold text-link hover:bg-sunken hover:text-link-hover">
              See all notifications
            </Link>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

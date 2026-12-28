"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markNotificationsRead, type BellItem } from "@/app/actions/notifications";
import { NotificationRow } from "@/components/shell/notification-bell";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/toast";
import { keepPage } from "@/lib/keep-page";

/** The full list on /notifications. */
export function NotificationList({ items: initial, unread: initialUnread }: { items: BellItem[]; unread: number }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [unread, setUnread] = useState(initialUnread);
  const [pending, startTransition] = useTransition();

  const mark = (ids?: number[]) => {
    const before = { items, unread };
    const now = new Date().toISOString();
    const cleared = ids ? items.filter((i) => !i.read_at && ids.includes(i.id)).length : unread;
    setItems((list) => list.map((i) => (!i.read_at && (!ids || ids.includes(i.id)) ? { ...i, read_at: now } : i)));
    setUnread((n) => Math.max(0, n - cleared));
    startTransition(async () => {
      const res = await keepPage(markNotificationsRead)(ids);
      if (res.ok) return router.refresh();
      setItems(before.items);
      setUnread(before.unread);
      // Opening one goes to its page; only "Mark all as read" waits for this answer.
      if (!ids) notify.error("They are still marked as not read", { description: res.error });
    });
  };

  return (
    <>
      {unread ? (
        <div className="mb-4 flex items-center justify-between gap-4">
          <p className="text-[16px] text-muted">{unread} not read</p>
          <Button variant="secondary" loading={pending} onClick={() => mark()}>
            Mark all as read
          </Button>
        </div>
      ) : null}
      <ul className="divide-y divide-line">
        {items.map((item) => (
          <li key={item.id} className="py-1">
            <NotificationRow item={item} onOpen={(i) => (i.read_at ? undefined : mark([i.id]))} />
          </li>
        ))}
      </ul>
    </>
  );
}

import { Suspense } from "react";
import { loadNotifications } from "@/app/actions/notifications";
import { NotificationBell } from "@/components/shell/notification-bell";
import { orNull } from "@/lib/or-null";

async function Loaded({ userId, className }: { userId: string; className?: string }) {
  // Not read this time: an empty bell, which asks again by itself every minute. It never takes the page down.
  const initial = (await orNull("notifications", loadNotifications())) ?? { items: [], unread: 0, total: 0 };
  return <NotificationBell userId={userId} initial={initial} className={className} />;
}

/** The bell with its first count already in the page. It never holds the page back. */
export function BellSlot({ userId, className }: { userId: string; className?: string }) {
  return (
    <Suspense fallback={null}>
      <Loaded userId={userId} className={className} />
    </Suspense>
  );
}

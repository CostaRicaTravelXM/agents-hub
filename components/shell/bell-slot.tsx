import { Suspense } from "react";
import { loadNotifications } from "@/app/actions/notifications";
import { NotificationBell } from "@/components/shell/notification-bell";

async function Loaded({ userId, className }: { userId: string; className?: string }) {
  const initial = await loadNotifications();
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

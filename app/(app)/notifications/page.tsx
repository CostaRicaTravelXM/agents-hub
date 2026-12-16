import type { Metadata } from "next";
import { Bell } from "lucide-react";
import { requireViewer } from "@/lib/auth";
import { loadNotifications } from "@/app/actions/notifications";
import { Page, PageHeader } from "@/components/shell/app-shell";
import { NotificationList } from "@/components/shell/notification-list";
import { Pagination, pageFrom } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/surface";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  await requireViewer("/notifications");
  const page = pageFrom((await searchParams).page);
  const { items, unread, total } = await loadNotifications(25, page);
  return (
    <Page className="max-w-[860px]">
      <div className="lg:pr-16">
        <PageHeader title="Notifications" lead="News about your quotes and messages from TravelXM." />
      </div>
      {items.length ? (
        <>
          {/* The key makes each page start from its own rows. */}
          <NotificationList key={page} items={items} unread={unread} />
          <Pagination base="/notifications" page={page} total={total} noun={["notification", "notifications"]} />
        </>
      ) : (
        <EmptyState icon={<Bell />} title="Nothing yet" body="When our team answers a quote or sends news, it shows here." />
      )}
    </Page>
  );
}

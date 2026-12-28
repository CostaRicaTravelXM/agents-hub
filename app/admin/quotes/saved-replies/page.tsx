import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { listSavedReplies } from "@/lib/hub/quote-desk-queries";
import { AdminHeader } from "@/components/admin/ui";
import { Tour } from "@/components/shell/tour";
import { ViewOnly } from "@/components/admin/permissions";
import { SavedRepliesEditor } from "@/components/admin/saved-replies-editor";

export const metadata: Metadata = { title: "Saved replies" };

export default async function SavedRepliesPage() {
  await requirePermission("quotes");
  const replies = await listSavedReplies();
  return (
    <>
      <AdminHeader back={{ href: "/admin/quotes", label: "Quotes" }} title="Saved replies" description="The answers the team writes most. In a request, press “Saved replies” above the reply box to use one." />
      <ViewOnly>
        <SavedRepliesEditor replies={replies} />
      </ViewOnly>
      <Tour name="admin.saved-replies" />
    </>
  );
}

import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { ViewOnly } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { Tour } from "@/components/shell/tour";
import { LinksEditor } from "@/components/admin/links-editor";

export const metadata: Metadata = { title: "Links" };

export default async function AdminLinksPage() {
  await requirePermission("links");
  const supabase = await createClient();
  const { data } = await supabase.from("hub_links").select("*").order("group_key").order("sort_order").order("created_at");
  return (
    <>
      <AdminHeader title="Links" description="Folders and pages outside the Hub, such as Google Drive." />
      <ViewOnly>
        <LinksEditor links={data ?? []} />
      </ViewOnly>
      <Tour name="admin.links" />
    </>
  );
}

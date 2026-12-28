import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { ViewOnly } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { Tour } from "@/components/shell/tour";
import { CategoriesEditor } from "@/components/admin/categories-editor";

export const metadata: Metadata = { title: "Categories" };

export default async function CategoriesPage() {
  await requirePermission("categories");
  const supabase = await createClient();
  const { data } = await supabase.from("categories").select("id, name, description, is_destination, courses(id)").order("sort_order");
  return (
    <>
      <AdminHeader title="Categories" description="The places and topics advisors filter the courses by." />
      <ViewOnly>
        <CategoriesEditor categories={(data ?? []).map((c) => ({ ...c, courses: c.courses.length }))} />
      </ViewOnly>
      <Tour name="admin.categories" />
    </>
  );
}

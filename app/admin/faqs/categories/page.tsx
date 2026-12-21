import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { ViewOnly } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { FaqCategoriesEditor } from "@/components/admin/faq-categories-editor";

export const metadata: Metadata = { title: "FAQ categories" };

export default async function FaqCategoriesPage() {
  await requirePermission("faqs");
  const supabase = await createClient();
  const { data, error } = await supabase.from("hub_faq_categories").select("id, slug, name, note, hub_faqs(id)").order("sort_order").order("created_at");
  if (error) throw error;
  return (
    <>
      <AdminHeader back={{ href: "/admin/faqs", label: "FAQs" }} title="FAQ categories" description="The groups advisors pick from at the top of the FAQs page. A category shows there once it has a published question." />
      <ViewOnly>
        <FaqCategoriesEditor categories={data.map((c) => ({ id: c.id, slug: c.slug, name: c.name, note: c.note, questions: c.hub_faqs.length }))} />
      </ViewOnly>
    </>
  );
}

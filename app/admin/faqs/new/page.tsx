import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { FaqForm } from "@/components/admin/faq-form";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/surface";

export const metadata: Metadata = { title: "New question" };

export default async function NewFaqPage({ searchParams }: PageProps<"/admin/faqs/new">) {
  await requirePermission("faqs", "create");
  const sp = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.from("hub_faq_categories").select("id, slug, name").order("sort_order").order("created_at");
  const categories = data ?? [];
  const wanted = Array.isArray(sp.category) ? sp.category[0] : sp.category;
  return (
    <>
      <AdminHeader back={{ href: "/admin/faqs", label: "FAQs" }} title="New question" description="Choose the category, write the question and its answer, then publish." />
      {categories.length ? (
        <div className="rounded-lg bg-card p-5 shadow-card md:p-8">
          <FaqForm categories={categories} defaultCategoryId={categories.find((c) => c.slug === wanted)?.id} />
        </div>
      ) : (
        <EmptyState
          title="Add a category first"
          body="Every question belongs to a category, such as Packing."
          action={
            <Button asChild>
              <Link href="/admin/faqs/categories">Go to categories</Link>
            </Button>
          }
        />
      )}
    </>
  );
}

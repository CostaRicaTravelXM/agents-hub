import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Eye } from "lucide-react";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { deleteFaq } from "@/app/actions/faqs-admin";
import { MoreMenu } from "@/components/admin/editor";
import { ViewOnly } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { FaqForm } from "@/components/admin/faq-form";
import { Button } from "@/components/ui/button";
import { STATUS_TONE, StatusDot } from "@/components/ui/surface";

export const metadata: Metadata = { title: "Edit question" };

export default async function EditFaqPage({ params }: PageProps<"/admin/faqs/[id]">) {
  await requirePermission("faqs");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const supabase = await createClient();
  const [{ data: item }, { data: categories }] = await Promise.all([
    supabase.from("hub_faqs").select("*").eq("id", id).maybeSingle(),
    supabase.from("hub_faq_categories").select("id, slug, name").order("sort_order").order("created_at"),
  ]);
  if (!item) notFound();
  const category = categories?.find((c) => c.id === item.category_id);
  return (
    <>
      <AdminHeader
        back={{ href: "/admin/faqs", label: "FAQs" }}
        title={item.question}
        description={
          <span className="inline-flex items-center gap-2 capitalize">
            <StatusDot tone={STATUS_TONE[item.status]} /> {item.status}
          </span>
        }
        actions={
          <>
            {item.status === "published" && category ? (
              <Button asChild variant="secondary">
                <Link href={`/faqs?category=${category.slug}`} target="_blank">
                  <Eye aria-hidden /> View as agent
                </Link>
              </Button>
            ) : null}
            <MoreMenu remove={{ run: deleteFaq.bind(null, item.id), label: "Delete this question", title: `Delete “${item.question}”?`, after: "/admin/faqs" }} />
          </>
        }
      />
      <div className="rounded-lg bg-card p-5 shadow-card md:p-8">
        <ViewOnly>
          <FaqForm item={item} categories={categories ?? []} />
        </ViewOnly>
      </div>
    </>
  );
}

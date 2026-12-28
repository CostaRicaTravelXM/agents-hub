import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Eye } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { deleteOffer } from "@/app/actions/hub-admin";
import { MoreMenu } from "@/components/admin/editor";
import { ViewOnly } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { OfferForm } from "@/components/admin/offer-form";
import { Button } from "@/components/ui/button";
import { STATUS_TONE, StatusDot } from "@/components/ui/surface";
import { offerIsCurrent } from "@/lib/hub/today";

export const metadata: Metadata = { title: "Edit offer" };

export default async function EditOffersPage({ params }: PageProps<"/admin/offers/[id]">) {
  await requirePermission("offers");
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: item }, { data: courses }] = await Promise.all([
    supabase.from("hub_offers").select("*").eq("id", id).maybeSingle(),
    // For "Suggest this offer after a masterclass".
    supabase.from("courses").select("id, title").neq("status", "archived").order("sort_order").order("created_at"),
  ]);
  if (!item) notFound();
  // What advisors see today. Anything else opens as a staff-only preview.
  const live = item.status === "published" && offerIsCurrent(item);
  return (
    <>
      <AdminHeader
        back={{ href: "/admin/offers", label: "Current Offers" }}
        title={item.title}
        description={
          <span className="inline-flex items-center gap-2 capitalize">
            <StatusDot tone={STATUS_TONE[item.status]} /> {item.status}
          </span>
        }
        actions={
          <>
            <Button asChild variant="secondary">
              {live ? (
                <Link href={`/offers/${item.slug}`} target="_blank">
                  <Eye aria-hidden /> View as agent
                </Link>
              ) : (
                <Link href={`/offers/${item.slug}?preview=1`} target="_blank">
                  <Eye aria-hidden /> Preview
                </Link>
              )}
            </Button>
            <MoreMenu remove={{ run: deleteOffer.bind(null, item.id), label: "Delete this offer", title: `Delete “${item.title}”?`, after: "/admin/offers" }} />
          </>
        }
      />
      <div className="rounded-lg bg-card p-5 shadow-card md:p-8">
        <ViewOnly>
          <OfferForm item={item} courses={courses ?? []} />
        </ViewOnly>
      </div>
    </>
  );
}

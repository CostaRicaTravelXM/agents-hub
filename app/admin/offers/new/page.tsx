import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { OfferForm } from "@/components/admin/offer-form";

export const metadata: Metadata = { title: "New offer" };

export default async function NewOffersPage() {
  await requirePermission("offers", "create");
  // For "Suggest this offer after a masterclass".
  const { data: courses } = await (await createClient()).from("courses").select("id, title").neq("status", "archived").order("sort_order").order("created_at");
  return (
    <>
      <AdminHeader back={{ href: "/admin/offers", label: "Current Offers" }} title="New offer" description="It starts as a draft: advisors see it when you publish it." />
      <div className="rounded-lg bg-card p-5 shadow-card md:p-8">
        <OfferForm courses={courses ?? []} />
      </div>
    </>
  );
}

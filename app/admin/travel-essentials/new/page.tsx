import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { EssentialForm } from "@/components/admin/essential-form";
import { LAYERS, type Layer } from "@/lib/hub/essentials";

export const metadata: Metadata = { title: "New collection" };

export default async function NewEssentialPage() {
  await requirePermission("travel_essentials", "create");
  const supabase = await createClient();
  const { data } = await supabase.from("hub_essentials").select("slug, title, layer, sort_order").order("layer").order("sort_order").order("title").limit(200);
  const others = (data ?? []).map((o) => ({ slug: o.slug, title: o.title, layer: ((LAYERS as readonly string[]).includes(o.layer) ? o.layer : "general") as Layer }));
  const nextOrder = Math.max(-1, ...(data ?? []).map((o) => o.sort_order)) + 1;
  return (
    <>
      <AdminHeader back={{ href: "/admin/travel-essentials", label: "Travel Essentials" }} title="New collection" description="Write the guide, add a cover and the Amazon list link, then publish." />
      <div className="rounded-lg bg-card p-5 shadow-card md:p-8">
        <EssentialForm others={others} nextOrder={nextOrder} />
      </div>
    </>
  );
}

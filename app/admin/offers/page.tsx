import type { Metadata } from "next";
import Link from "next/link";
import { BadgePercent, Plus } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { Can, ViewOnly } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { Tour } from "@/components/shell/tour";
import { HubAdminList } from "@/components/admin/hub-admin-list";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/utils";
import { hubToday } from "@/lib/hub/today";

export const metadata: Metadata = { title: "Current Offers" };

export default async function AdminOffersPage() {
  await requirePermission("offers");
  const supabase = await createClient();
  const { data } = await supabase.from("hub_offers").select("*").order("sort_order").order("created_at");
  const today = hubToday();
  const rows = (data ?? []).map((m) => ({
    id: m.id,
    href: `/admin/offers/${m.id}`,
    title: m.title,
    subtitle: [m.valid_from ? `From ${formatDate(m.valid_from)}` : null, m.valid_until ? `Until ${formatDate(m.valid_until)}` : null].filter(Boolean).join(" · ") || "No dates",
    status: m.status,
    imageKey: m.image_key,
    note: m.valid_until && m.valid_until < today ? "Expired" : m.valid_from && m.valid_from > today ? "Not started" : null,
    portrait: false,
  }));
  return (
    <>
      <AdminHeader
        title="Current Offers"
        description="Advisors see an offer from its first day to its last."
        actions={
          <Can action="create">
            <Button asChild>
              <Link href="/admin/offers/new">
                <Plus aria-hidden /> New offer
              </Link>
            </Button>
          </Can>
        }
      />
      <ViewOnly>
        <HubAdminList table="hub_offers" rows={rows} newHref="/admin/offers/new" newLabel="New offer" emptyIcon={<BadgePercent aria-hidden />} emptyTitle="No offers yet" emptyBody="An offer is something advisors can sell to their clients now, with its dates and its flyer." />
      </ViewOnly>
      <Tour name="admin.offers" />
    </>
  );
}

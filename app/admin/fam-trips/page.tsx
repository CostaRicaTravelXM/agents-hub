import type { Metadata } from "next";
import Link from "next/link";
import { PlaneTakeoff, Plus } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { Can, ViewOnly } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { famTripTiming } from "@/lib/hub/fam";
import { famTripIsPast, hubToday } from "@/lib/hub/today";
import { formatDate } from "@/lib/utils";
import { AdminHeader } from "@/components/admin/ui";
import { Tour } from "@/components/shell/tour";
import { HubAdminList } from "@/components/admin/hub-admin-list";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "FAM Trips" };

export default async function AdminFamTripsPage() {
  await requirePermission("fam_trips");
  const supabase = await createClient();
  const { data } = await supabase.from("hub_fam_trips").select("*").order("sort_order").order("created_at");
  const today = hubToday();
  const rows = (data ?? []).map((m) => ({
    id: m.id,
    href: `/admin/fam-trips/${m.id}`,
    title: m.title,
    subtitle: [m.audience === "groups" ? "Group trip" : null, m.starts_on ? `Starts ${formatDate(m.starts_on)}` : famTripTiming(m), `${m.nights} nights`, m.regions.join(", ")].filter(Boolean).join(" · "),
    status: m.status,
    imageKey: m.image_key,
    // Past trips stay here for staff; advisors no longer see them.
    note: famTripIsPast(m, today) ? "Past" : !m.cta_url ? "No form link" : null,
    portrait: false,
  }));
  return (
    <>
      <AdminHeader
        title="FAM Trips"
        description="Trips advisors can ask to join. The ones with a date come first, soonest first."
        actions={
          <Can action="create">
            <Button asChild>
              <Link href="/admin/fam-trips/new">
                <Plus aria-hidden /> New FAM trip
              </Link>
            </Button>
          </Can>
        }
      />
      <ViewOnly>
        <HubAdminList table="hub_fam_trips" rows={rows} newHref="/admin/fam-trips/new" newLabel="New FAM trip" emptyIcon={<PlaneTakeoff aria-hidden />} emptyTitle="No FAM trips yet" emptyBody="A FAM trip brings advisors to Costa Rica. They see it here and ask for a place." />
      </ViewOnly>
      <Tour name="admin.fam-trips" />
    </>
  );
}

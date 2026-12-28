import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Eye } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { deleteFamTrip } from "@/app/actions/hub-admin";
import { MoreMenu } from "@/components/admin/editor";
import { ViewOnly } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { FamTripForm } from "@/components/admin/fam-trip-form";
import { Button } from "@/components/ui/button";
import { STATUS_TONE, StatusDot } from "@/components/ui/surface";
import { famTripIsPast } from "@/lib/hub/today";
import { Panel, Table, Td, Th } from "@/components/admin/ui";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Edit trip" };

export default async function EditFamTripsPage({ params }: PageProps<"/admin/fam-trips/[id]">) {
  await requirePermission("fam_trips");
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: item }, { data: groups }, { data: picked }, { data: opens }] = await Promise.all([
    supabase.from("hub_fam_trips").select("*").eq("id", id).maybeSingle(),
    supabase.from("groups").select("id, name, group_members(count)").order("name"),
    supabase.from("hub_fam_trip_groups").select("group_id").eq("fam_trip_id", id),
    // Who opened the interest form, newest first. Empty for a role that cannot read it.
    supabase.rpc("hub_fam_interest_list", { p_trip: id }),
  ]);
  if (!item) notFound();
  const past = famTripIsPast(item);
  // What advisors see today. Anything else opens as a staff-only preview.
  const live = item.status === "published" && !past;
  return (
    <>
      <AdminHeader
        back={{ href: "/admin/fam-trips", label: "FAM Trips" }}
        title={item.title}
        description={
          <span className="inline-flex items-center gap-2 capitalize">
            <StatusDot tone={STATUS_TONE[item.status]} /> {item.status}
            {past ? <span className="normal-case">· Past: advisors no longer see it</span> : null}
          </span>
        }
        actions={
          <>
            <Button asChild variant="secondary">
              {live ? (
                <Link href={`/fam-trips/${item.slug}`} target="_blank">
                  <Eye aria-hidden /> View as agent
                </Link>
              ) : (
                <Link href={`/fam-trips/${item.slug}?preview=1`} target="_blank">
                  <Eye aria-hidden /> Preview
                </Link>
              )}
            </Button>
            <MoreMenu remove={{ run: deleteFamTrip.bind(null, item.id), label: "Delete this trip", title: `Delete “${item.title}”?`, after: "/admin/fam-trips" }} />
          </>
        }
      />
      <div className="rounded-lg bg-card p-5 shadow-card md:p-8">
        <ViewOnly>
          <FamTripForm
            item={item}
            groups={(groups ?? []).map((g) => ({ id: g.id, name: g.name, members: g.group_members[0]?.count ?? 0 }))}
            groupIds={(picked ?? []).map((p) => p.group_id)}
          />
        </ViewOnly>
      </div>
      <div className="mt-6" data-fam-interest>
        <Panel
          title={`Advisors who opened the interest form: ${opens?.length ?? 0}`}
          description="Who looked, newest first. The answers themselves are in Zoho."
        >
          {opens?.length ? (
            <Table>
              <thead>
                <tr>
                  <Th>Advisor</Th>
                  <Th>Agency</Th>
                  <Th>Last opened</Th>
                  <Th>Days</Th>
                </tr>
              </thead>
              <tbody>
                {opens.map((o) => (
                  <tr key={o.user_id}>
                    <Td>
                      <span className="block font-semibold text-ink">{o.full_name}</span>
                      <a href={`mailto:${o.email}`} className="xm-link break-all">
                        {o.email}
                      </a>
                    </Td>
                    <Td>{o.company || "Not given"}</Td>
                    <Td>{formatDate(o.last_opened_at, { month: "short", day: "numeric", year: "numeric", timeZone: "America/Costa_Rica" })}</Td>
                    <Td>{o.days}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <p className="text-[15px] text-muted">Nobody has opened the form yet.</p>
          )}
        </Panel>
      </div>
    </>
  );
}

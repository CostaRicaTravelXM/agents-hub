import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { can, requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import { AdminHeader, Panel } from "@/components/admin/ui";
import { deleteGroup } from "@/app/actions/admin";
import { MoreMenu } from "@/components/admin/editor";
import { ViewOnly } from "@/components/admin/permissions";
import { Pagination, pageFrom, pageRange } from "@/components/ui/pagination";
import { AddMembers, GroupForm, InviteLink, MemberRow } from "@/components/admin/group-editors";

export const metadata: Metadata = { title: "Group" };

export default async function GroupPage({ params, searchParams }: PageProps<"/admin/groups/[id]">) {
  const viewer = await requirePermission("groups");
  const canEdit = can(viewer, "groups", "update");
  const { id } = await params;
  const page = pageFrom((await searchParams).page);
  const supabase = await createClient();
  const [{ data: group }, { data: courses }, { data: members, count, error }, { data: limited }] = await Promise.all([
    supabase.from("groups").select("*, course_groups(course_id)").eq("id", id).maybeSingle(),
    supabase.from("courses").select("id, title, visibility").neq("status", "archived").order("sort_order"),
    supabase
      .from("group_members")
      .select("user_id, created_at, joined_via, profile:profiles!group_members_user_id_fkey(full_name, email, company)", { count: "exact" })
      .eq("group_id", id)
      .order("created_at", { ascending: false })
      .order("user_id")
      .range(...pageRange(page)),
    supabase.from("hub_fam_trip_groups").select("trip:hub_fam_trips(title, audience)").eq("group_id", id),
  ]);
  if (!group) notFound();
  // The page asked for is past the end, for example after the last person on it was removed.
  if (error?.code === "PGRST103") redirect(`/admin/groups/${id}`);
  if (error) throw new Error(`group members: ${error.message}`);
  const total = count ?? members.length;
  const trips = (limited ?? []).flatMap((l) => (l.trip?.audience === "groups" ? [`“${l.trip.title}”`] : []));

  return (
    <>
      <AdminHeader
        back={{ href: "/admin/groups", label: "Groups" }}
        title={group.name}
        description={`${total} members · ${group.course_groups.length} courses`}
        actions={
          <MoreMenu
            remove={{
              run: deleteGroup.bind(null, group.id),
              label: "Delete this group",
              title: `Delete “${group.name}”?`,
              body: `Its members lose access to its courses. Their progress and certificates are kept.${
                trips.length
                  ? ` These FAM trips are limited to this group: ${trips.slice(0, 5).join(", ")}${trips.length > 5 ? ` and ${trips.length - 5} more` : ""}. Its members will no longer see them, and a trip with no other group is hidden from every advisor until you choose again who can apply.`
                  : ""
              }`,
            }}
          />
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-6">
          <Panel title="Invite link" description="Send it to the people who should be in this group.">
            <InviteLink groupId={group.id} code={group.join_code} enabled={group.join_enabled} canEdit={canEdit} baseUrl={env.appUrl} />
          </Panel>
          <Panel title={`Members (${total})`}>
            {canEdit ? (
              <div className="mb-5 border-b border-line pb-5">
                <AddMembers groupId={group.id} />
              </div>
            ) : null}
            {members.length ? (
              <ul className="divide-y divide-line">
                {members.map((m) => (
                  <MemberRow
                    key={m.user_id}
                    groupId={group.id}
                    member={{
                      id: m.user_id,
                      name: m.profile?.full_name ?? null,
                      email: m.profile?.email ?? "",
                      company: m.profile?.company ?? null,
                      joined: m.created_at,
                      via: m.joined_via,
                    }}
                  />
                ))}
              </ul>
            ) : (
              <p className="text-[15px] text-muted">Nobody yet. Send the invite link, or add them by email.</p>
            )}
            {total > members.length ? <Pagination base={`/admin/groups/${group.id}`} page={page} total={total} noun={["member", "members"]} /> : null}
          </Panel>
        </div>
        <Panel title="Name and courses">
          <ViewOnly>
            <GroupForm group={group} courses={{ all: courses ?? [], selected: group.course_groups.map((c) => c.course_id) }} />
          </ViewOnly>
        </Panel>
      </div>
    </>
  );
}

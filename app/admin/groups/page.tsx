import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Users } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ListEmpty } from "@/components/admin/list-empty";
import { Can } from "@/components/admin/permissions";
import { AdminHeader, Table, Td, Th } from "@/components/admin/ui";
import { Tour } from "@/components/shell/tour";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/surface";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Groups" };

export default async function GroupsPage() {
  await requirePermission("groups");
  const supabase = await createClient();
  const { data: groups } = await supabase
    .from("groups")
    .select("id, name, description, join_code, join_enabled, created_at, group_members(count), course_groups(count)")
    .order("created_at", { ascending: false });

  return (
    <>
      <AdminHeader
        title="Groups"
        description="A group opens courses the other advisors do not see."
        actions={
          <Can action="create">
            <Button asChild>
              <Link href="/admin/groups/new">
                <Plus aria-hidden /> New group
              </Link>
            </Button>
          </Can>
        }
      />
      {groups?.length ? (
        <Table>
          <thead>
            <tr>
              <Th>Group</Th>
              <Th>Invite code</Th>
              <Th className="text-right">Members</Th>
              <Th className="text-right">Courses</Th>
              <Th>Created</Th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.id} className="transition-colors duration-120 hover:bg-page">
                <Td>
                  <Link href={`/admin/groups/${g.id}`} className="font-semibold text-ink hover:text-link">
                    {g.name}
                  </Link>
                  {g.description ? <p className="line-clamp-1 text-[15px] text-muted">{g.description}</p> : null}
                </Td>
                <Td>
                  <span className="font-ui font-semibold tracking-[0.12em] text-ink">{g.join_code}</span>
                  {!g.join_enabled ? <Badge tone="neutral" className="ml-2">Closed</Badge> : null}
                </Td>
                <Td className="text-right tabular-nums">{g.group_members[0]?.count ?? 0}</Td>
                <Td className="text-right tabular-nums">{g.course_groups[0]?.count ?? 0}</Td>
                <Td className="whitespace-nowrap text-muted">{formatDate(g.created_at)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : (
        <ListEmpty
          icon={<Users aria-hidden />}
          title="No groups yet"
          body="Make one for a partner program or a single agency, to open courses only they see."
          add={{ href: "/admin/groups/new", label: "New group" }}
        />
      )}
      <Tour name="admin.groups" />
    </>
  );
}

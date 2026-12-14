import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { listRoles } from "@/lib/roles";
import { summarizePermissions } from "@/lib/permissions";
import { AdminHeader, Table, Td, Th } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/surface";
import { formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Roles" };

const SUMMARY = {
  admin: "Everything, including the team and roles",
  agent: "The Hub only. No access to Admin",
} as const;

/** Admins only: every role, what it can do in Admin and how many people hold it. */
export default async function RolesPage() {
  await requireAdmin();
  const supabase = createServiceClient();
  const [roles, { data: team }, { count: agents }] = await Promise.all([
    listRoles(),
    supabase.from("profiles").select("role, hub_role_id").neq("role", "agent"),
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "agent"),
  ]);
  const people = (r: (typeof roles)[number]) => {
    if (r.systemKey === "agent") return agents ?? 0;
    if (r.systemKey) return (team ?? []).filter((p) => p.role === r.systemKey && !p.hub_role_id).length;
    return (team ?? []).filter((p) => p.hub_role_id === r.id).length;
  };

  return (
    <>
      <AdminHeader
        title="Roles"
        description="What each kind of account can do in Admin. Create a role, choose what it can view, create, edit and delete, then give it to people from the Team page."
        actions={
          <Button asChild>
            <Link href="/admin/roles/new">
              <Plus aria-hidden /> New role
            </Link>
          </Button>
        }
      />
      <Table>
        <thead>
          <tr>
            <Th>Role</Th>
            <Th>Can do</Th>
            <Th className="text-right">People</Th>
          </tr>
        </thead>
        <tbody>
          {roles.map((r) => (
            <tr key={r.id} className="transition-colors duration-120 hover:bg-page">
              <Td className="min-w-[220px]">
                <Link href={`/admin/roles/${r.id}`} className="font-semibold text-ink hover:text-link">
                  {r.name}
                </Link>
                {r.systemKey ? (
                  <Badge tone="neutral" className="ml-2">
                    Built-in
                  </Badge>
                ) : null}
                {r.description ? <p className="mt-0.5 max-w-md text-[13px] text-muted">{r.description}</p> : null}
              </Td>
              <Td className="max-w-md">{r.systemKey === "admin" || r.systemKey === "agent" ? SUMMARY[r.systemKey] : summarizePermissions(r.permissions)}</Td>
              <Td className="text-right whitespace-nowrap">{formatNumber(people(r))}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
      <p className="mt-6 max-w-2xl text-[15px] text-muted">
        To give someone a role, open the{" "}
        <Link href="/admin/team" className="xm-link">
          Team
        </Link>{" "}
        page, or open their page from Agents and change their role there.
      </p>
    </>
  );
}

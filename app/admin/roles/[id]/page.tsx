import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { listRoles } from "@/lib/roles";
import { AdminHeader, Panel } from "@/components/admin/ui";
import { RoleForm } from "@/components/admin/role-form";
import { formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Role" };

export default async function RolePage({ params }: PageProps<"/admin/roles/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const role = (await listRoles()).find((r) => r.id === id);
  if (!role) notFound();

  const supabase = createServiceClient();
  const holders = supabase.from("profiles").select("id, full_name, email", { count: "exact" }).order("full_name").limit(50);
  const { data: people, count } = await (role.systemKey ? holders.eq("role", role.systemKey).is("hub_role_id", null) : holders.eq("hub_role_id", role.id));
  const total = count ?? 0;

  return (
    <>
      <AdminHeader
        back={{ href: "/admin/roles", label: "Roles" }}
        title={role.name}
        description={role.systemKey ? "Built-in role" : (role.description ?? "Custom role")}
      />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="rounded-lg bg-card p-5 shadow-card md:p-8">
          <RoleForm key={JSON.stringify(role)} role={{ ...role, people: total }} />
        </div>
        <Panel title={`People with this role (${formatNumber(total)})`}>
          {people?.length ? (
            <>
              <ul className="divide-y divide-line">
                {people.map((p) => (
                  <li key={p.id} className="py-2.5 first:pt-0 last:pb-0">
                    <Link href={`/admin/agents/${p.id}`} className="font-ui text-[15px] font-semibold text-ink hover:text-link">
                      {p.full_name ?? p.email}
                    </Link>
                    <p className="text-[13px] break-all text-muted">{p.email}</p>
                  </li>
                ))}
              </ul>
              {total > people.length ? <p className="mt-4 text-[14px] text-muted">Showing the first {people.length}.</p> : null}
            </>
          ) : (
            <p className="text-[15px] text-muted">
              Nobody yet. {role.systemKey === "agent" ? "" : "Give it to someone from the Team page, or from their own page under Agents."}
            </p>
          )}
        </Panel>
      </div>
    </>
  );
}

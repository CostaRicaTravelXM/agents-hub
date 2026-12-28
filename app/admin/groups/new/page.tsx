import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { AdminHeader } from "@/components/admin/ui";
import { GroupForm } from "@/components/admin/group-editors";

export const metadata: Metadata = { title: "New group" };

export default async function NewGroup() {
  await requirePermission("groups", "create");
  return (
    <>
      <AdminHeader back={{ href: "/admin/groups", label: "Groups" }} title="New group" description="Next you add its people and its courses." />
      <div className="max-w-2xl rounded-lg bg-card p-5 shadow-card md:p-8">
        <GroupForm />
      </div>
    </>
  );
}

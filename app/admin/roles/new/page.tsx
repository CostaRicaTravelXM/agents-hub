import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { AdminHeader } from "@/components/admin/ui";
import { RoleForm } from "@/components/admin/role-form";

export const metadata: Metadata = { title: "New role" };

export default async function NewRolePage() {
  await requireAdmin();
  return (
    <>
      <AdminHeader back={{ href: "/admin/roles", label: "Roles" }} title="New role" description="Name it and choose what it can do. Nobody holds a new role until you give it to them." />
      <div className="max-w-4xl rounded-lg bg-card p-5 shadow-card md:p-8">
        <RoleForm />
      </div>
    </>
  );
}

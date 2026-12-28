import { redirect } from "next/navigation";
import { adminHome, requireStaff } from "@/lib/auth";
import { EmptyState } from "@/components/ui/surface";

/** The way into Admin: "My day" for whoever works on quotes, for the others the first area their role can open. */
export default async function AdminPage() {
  const viewer = await requireStaff();
  const home = adminHome(viewer);
  if (home !== "/admin") redirect(home);
  return (
    <EmptyState
      title="Nothing to manage yet"
      body={`Your role (${viewer.roleName}) has no access to any area of Admin. Ask an admin to change what it can do.`}
    />
  );
}

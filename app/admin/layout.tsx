import Link from "next/link";
import { requireStaff, isAdmin } from "@/lib/auth";
import { PermissionsProvider } from "@/components/admin/permissions";
import { LogoBadge, Wordmark } from "@/components/brand";
import { AdminMobileNav, AdminSidebarNav } from "@/components/admin/admin-nav";
import { BellSlot } from "@/components/shell/bell-slot";
import { UserMenu } from "@/components/shell/user-menu";
import { RoleLine, ViewSwitch } from "@/components/shell/view-switch";
import { Badge } from "@/components/ui/surface";

export const metadata = { title: { default: "Admin", template: "%s · Admin · TravelXM Agents Hub" } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireStaff();
  const admin = isAdmin(viewer.profile);
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[264px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-page px-4 pt-6 pb-4 lg:flex">
        <Link href="/admin" className="mb-4 flex shrink-0 items-center gap-3 px-2" aria-label="Admin overview">
          <LogoBadge size={56} />
          <Wordmark />
        </Link>
        <ViewSwitch current="admin" className="shrink-0" />
        <RoleLine roleName={viewer.roleName} className="mt-2 mb-5 shrink-0" />
        <div className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 pb-4 [scrollbar-width:thin]">
          <AdminSidebarNav isAdmin={admin} permissions={viewer.permissions} />
        </div>
        <div className="border-t border-line pt-4">
          <UserMenu name={viewer.profile.full_name} email={viewer.email} avatarUrl={viewer.profile.avatar_url} />
        </div>
      </aside>
      <div className="min-w-0">
        <header className="xm-glass-header sticky top-0 z-40 flex h-16 items-center justify-between border-b border-line px-4 lg:hidden">
          <div className="flex items-center gap-2">
            <AdminMobileNav isAdmin={admin} permissions={viewer.permissions} roleName={viewer.roleName} />
            <Wordmark />
          </div>
          <div className="flex items-center gap-3">
            <Badge tone="inverse">Admin</Badge>
            <BellSlot userId={viewer.id} className="size-11 shadow-none" />
          </div>
        </header>
        <div className="fixed top-3 right-5 z-40 hidden lg:block">
          <BellSlot userId={viewer.id} />
        </div>
        <main id="main" className="px-4 pt-6 pb-20 md:px-8 md:pt-10 xl:px-12">
          <div className="mx-auto max-w-[1280px]">
            <PermissionsProvider permissions={viewer.permissions}>{children}</PermissionsProvider>
          </div>
        </main>
      </div>
    </div>
  );
}

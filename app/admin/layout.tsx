import Link from "next/link";
import { can, requireStaff, isAdmin } from "@/lib/auth";
import { getStaffPrefs } from "@/lib/hub/quote-desk-queries";
import { StaffSearch } from "@/components/admin/staff-search";
import { PermissionsProvider } from "@/components/admin/permissions";
import { LogoBadge, Wordmark } from "@/components/brand";
import { AdminMobileNav, AdminSidebarNav } from "@/components/admin/admin-nav";
import { BellSlot } from "@/components/shell/bell-slot";
import { AccountMenu } from "@/components/shell/user-menu";
import { RoleLine, ViewSwitch } from "@/components/shell/view-switch";
import { Badge } from "@/components/ui/surface";

export const metadata = { title: { default: "Admin", template: "%s · Admin · TravelXM Agents Hub" } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireStaff();
  const { menu } = await getStaffPrefs(viewer.id);
  const admin = isAdmin(viewer.profile);
  const finds = { people: can(viewer, "agents", "read"), requests: can(viewer, "quotes", "read") };
  const searches = finds.people || finds.requests;
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[264px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-page px-4 pt-6 pb-4 lg:flex">
        <Link href="/admin" className="mb-4 flex shrink-0 items-center gap-3 px-2" aria-label="Admin home">
          <LogoBadge size={56} />
          <Wordmark />
        </Link>
        <ViewSwitch current="admin" className="shrink-0" />
        <RoleLine roleName={viewer.roleName} className="mt-2 mb-5 shrink-0" />
        {/* The account is top right, beside the bell, so the menu has the whole height. */}
        <div data-tour="admin-menu" className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 [scrollbar-width:thin]">
          <AdminSidebarNav isAdmin={admin} permissions={viewer.permissions} menu={menu} />
        </div>
      </aside>
      <div className="min-w-0">
        <header className="xm-glass-header sticky top-0 z-40 flex h-16 items-center justify-between border-b border-line px-4 lg:hidden">
          <div className="flex items-center gap-2">
            <AdminMobileNav isAdmin={admin} permissions={viewer.permissions} menu={menu} roleName={viewer.roleName} />
            <Wordmark />
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="inverse" className="max-[359px]:hidden">
              Admin
            </Badge>
            {searches ? <StaffSearch {...finds} compact /> : null}
            <BellSlot userId={viewer.id} className="size-11 shadow-none" />
          </div>
        </header>
        <div data-top-right className="fixed top-3 right-5 z-40 hidden items-center gap-2 lg:flex">
          {searches ? <StaffSearch {...finds} /> : null}
          <BellSlot userId={viewer.id} />
          <AccountMenu name={viewer.profile.full_name} email={viewer.email} avatarUrl={viewer.profile.avatar_url} />
        </div>
        {/* From 1024px the page starts under the bell and the account button (12 + 48px), so a page's own buttons never sit beneath them. */}
        <main id="main" className="px-4 pt-6 pb-20 has-[[data-save-bar]]:pb-36 md:px-8 md:pt-10 lg:pt-[76px] xl:px-12">
          <div className="mx-auto max-w-[1280px]">
            <PermissionsProvider permissions={viewer.permissions}>{children}</PermissionsProvider>
          </div>
        </main>
      </div>
    </div>
  );
}

import Link from "next/link";
import type { Viewer } from "@/lib/auth";
import { isStaff } from "@/lib/auth";
import { LogoBadge, Wordmark } from "@/components/brand";
import { BellSlot } from "@/components/shell/bell-slot";
import { BottomTabs, SidebarNav } from "@/components/shell/nav";
import { ProfileBanner } from "@/components/shell/profile-banner";
import { AccountMenu } from "@/components/shell/user-menu";
import { ViewSwitch } from "@/components/shell/view-switch";
import { cn } from "@/lib/utils";

export function AppShell({ viewer, children }: { viewer: Viewer; children: React.ReactNode }) {
  const staff = isStaff(viewer.profile);
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[296px_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-4 py-2 font-ui font-semibold focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      {/* Desktop sidebar: 296px, so the longest label and its badge share one line even beside a scrollbar. */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-page px-3 pt-6 pb-3 lg:flex">
        <Link href="/dashboard" className={cn("flex shrink-0 items-center gap-3 px-2 whitespace-nowrap", staff ? "mb-4" : "mb-8")} aria-label="TravelXM Agents Hub home">
          <LogoBadge size={56} priority />
          <Wordmark />
        </Link>
        {staff ? <ViewSwitch current="hub" className="mb-4 shrink-0" /> : null}
        {/* Only the links scroll on a short screen. The account is top right, beside the bell. */}
        <div data-tour="main-menu" className="-mx-3 min-h-0 flex-1 overflow-y-auto px-3 [scrollbar-width:thin]">
          <SidebarNav />
        </div>
      </aside>

      <div className="min-w-0">
        {/* The bell floats top right on every page, over the page's own top padding. From 1024px the account button sits to its right, nearest the window edge. */}
        <div data-top-right className="fixed top-[calc(12px+env(safe-area-inset-top))] right-3 z-40 flex items-center gap-2 md:right-5">
          <BellSlot userId={viewer.id} />
          <AccountMenu name={viewer.profile.full_name} email={viewer.email} avatarUrl={viewer.profile.avatar_url} className="hidden lg:grid" />
        </div>
        {!staff && (!viewer.profileCompleted || viewer.profileDetailsOwed) ? <ProfileBanner /> : null}
        <main id="main" className="pb-[calc(84px+env(safe-area-inset-bottom)+24px)] lg:pb-16">
          {children}
        </main>
      </div>

      <BottomTabs showAdmin={staff} name={viewer.profile.full_name} avatarUrl={viewer.profile.avatar_url} />
    </div>
  );
}

/** Standard page frame inside the shell. */
export function Page({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("xm-container pt-[calc(1.5rem+env(safe-area-inset-top))] md:pt-[calc(2.5rem+env(safe-area-inset-top))] lg:pt-10", className)}>{children}</div>;
}

export function PageHeader({
  title,
  lead,
  actions,
}: {
  title: string;
  lead?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="xm-reveal mb-7 flex flex-col gap-4 md:mb-10 md:flex-row md:items-end md:justify-between">
      <div data-tour="page-title" className="max-w-2xl">
        <h1 className="xm-title">{title}</h1>
        {lead ? <p className="xm-lead mt-3 text-muted">{lead}</p> : null}
      </div>
      {actions ? <div data-tour="page-actions" className="flex shrink-0 gap-3">{actions}</div> : null}
    </header>
  );
}

"use client";

import { useId, useOptimistic, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft, Menu as MenuIcon } from "lucide-react";
import { adminMenu } from "@/components/admin/admin-menu";
import { StaffSwitch } from "@/components/quotes/staff-switch";
import { ReplayTours } from "@/components/shell/replay-tours";
import { RoleLine, ViewSwitch } from "@/components/shell/view-switch";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";
import { cn } from "@/lib/utils";
import type { Permissions } from "@/lib/permissions";

type Access = { isAdmin: boolean; permissions: Permissions; menu: "simple" | "advanced" };

function Links({ isAdmin, permissions, menu }: Access) {
  const pathname = usePathname();
  const uid = useId();
  const [shown, setShown] = useOptimistic(menu);
  const { groups, active: current, shorter } = adminMenu({ isAdmin, permissions, advanced: shown === "advanced", pathname });
  return (
    <nav aria-label="Admin" className="flex flex-col gap-5">
      {groups.map((group, index) => {
        const id = `${uid}-group-${index}`;
        return (
          <div key={group.label} role="group" aria-labelledby={id}>
            <p id={id} data-nav-label className="mb-1 truncate px-3 font-ui text-[15px] font-semibold text-muted">
              {group.label}
            </p>
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const active = item.href === current;
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "group flex h-11 items-center gap-3 rounded-md px-3 font-ui text-[15px] font-semibold whitespace-nowrap transition-colors duration-120 ease-standard",
                        active ? "bg-card text-ink shadow-card" : "text-body hover:bg-sunken hover:text-ink",
                      )}
                    >
                      <Icon aria-hidden className={cn("size-5 shrink-0 stroke-[1.75] transition-colors duration-120", active ? "text-primary" : "text-muted group-hover:text-ink")} />
                      <span data-nav-label className="min-w-0 truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      <div className="border-t border-line pt-3">
        <Link
          href="/dashboard"
          className="flex h-11 items-center gap-3 rounded-md px-3 font-ui text-[15px] font-semibold whitespace-nowrap text-body transition-colors duration-120 ease-standard hover:bg-sunken hover:text-ink"
        >
          <ChevronLeft aria-hidden className="size-5 shrink-0 stroke-[1.75] text-muted" />
          <span data-nav-label className="min-w-0 truncate">Back to the Hub</span>
        </Link>
        <ReplayTours
          home="/admin"
          className="flex h-11 w-full items-center gap-3 rounded-md px-3 font-ui text-[15px] font-semibold whitespace-nowrap text-body transition-colors duration-120 ease-standard hover:bg-sunken hover:text-ink"
        />
      </div>
      {shorter ? (
        <div className="sticky bottom-0 -mx-1 border-t border-line bg-page px-1 pt-3 pb-1 max-lg:-bottom-6 max-lg:-mb-6 max-lg:bg-card max-lg:pb-6">
          <StaffSwitch pref="menu" value={shown} onShow={(v) => setShown(v as Access["menu"])} />
          <p className="mt-2 px-1 text-[15px] leading-snug text-muted">{shown === "simple" ? "Press Advanced to see every part of Admin." : "Press Simple to see only the everyday parts."}</p>
        </div>
      ) : null}
    </nav>
  );
}

export function AdminSidebarNav(access: Access) {
  return <Links {...access} />;
}

export function AdminMobileNav({ roleName, ...access }: Access & { roleName: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger data-tour="admin-menu" aria-label="Open admin menu" className="grid size-11 place-items-center rounded-md text-ink hover:bg-sunken">
        <MenuIcon aria-hidden className="size-5 stroke-[1.75]" />
      </DialogTrigger>
      <DialogContent title="Admin portal" side="sheet">
        {/* The menu stays mounted from page to page, so choosing one has to put it away. */}
        <div onClick={(e) => (e.target as Element).closest("a") && setOpen(false)}>
          <ViewSwitch current="admin" />
          <RoleLine roleName={roleName} className="mt-2 mb-5" />
          <Links {...access} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

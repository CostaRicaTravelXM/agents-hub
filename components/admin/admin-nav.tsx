"use client";

import { useId } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BadgePercent,
  Bell,
  BookMarked,
  BookOpen,
  ChartNoAxesCombined,
  ChevronLeft,
  CircleQuestionMark,
  FileDown,
  ImageUp,
  KeyRound,
  Link2,
  MailCheck,
  MessagesSquare,
  Menu as MenuIcon,
  PlaneTakeoff,
  ShieldCheck,
  ShoppingBag,
  Tags,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { RoleLine, ViewSwitch } from "@/components/shell/view-switch";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";
import { cn } from "@/lib/utils";
import { allows, type ModuleKey, type Permissions } from "@/lib/permissions";

/** An item shows when the role can view its area; the ones without an area are for admins only. */
type Item = { href: string; label: string; icon: LucideIcon; area?: ModuleKey; exact?: boolean; also?: string };
type Access = { isAdmin: boolean; permissions: Permissions };
type Group = { label: string; items: Item[] };

/** The admin menu, grouped by what the team comes here to do. */
const groups: Group[] = [
  {
    label: "Insights",
    items: [
      { href: "/admin", label: "Overview", area: "overview", icon: ChartNoAxesCombined, exact: true },
      { href: "/admin/reports", label: "Reports", area: "reports", icon: MailCheck },
    ],
  },
  {
    label: "Learning",
    items: [
      { href: "/admin/courses", label: "Courses", area: "courses", icon: BookOpen, also: "/admin/lessons" },
      { href: "/admin/categories", label: "Categories", area: "categories", icon: Tags },
    ],
  },
  {
    label: "People",
    items: [
      { href: "/admin/agents", label: "Agents", area: "agents", icon: UserRound },
      { href: "/admin/groups", label: "Groups", area: "groups", icon: Users },
      { href: "/admin/team", label: "Team", icon: ShieldCheck },
      { href: "/admin/roles", label: "Roles", icon: KeyRound },
    ],
  },
  {
    label: "Sales",
    items: [
      { href: "/admin/quotes", label: "Quotes", area: "quotes", icon: MessagesSquare },
      { href: "/admin/notifications", label: "Notifications", area: "notifications", icon: Bell },
    ],
  },
  {
    label: "Hub content",
    items: [
      { href: "/admin/fam-trips", label: "FAM Trips", area: "fam_trips", icon: PlaneTakeoff },
      { href: "/admin/offers", label: "Offers", area: "offers", icon: BadgePercent },
      { href: "/admin/books", label: "Books", area: "books", icon: BookMarked },
      { href: "/admin/links", label: "Links", area: "links", icon: Link2 },
      { href: "/admin/travel-essentials", label: "Travel Essentials", area: "travel_essentials", icon: ShoppingBag },
      { href: "/admin/faqs", label: "FAQs", area: "faqs", icon: CircleQuestionMark },
    ],
  },
  {
    label: "Tools",
    items: [
      { href: "/admin/tools/pdf-optimizer", label: "PDF Optimizer", icon: FileDown },
      { href: "/admin/tools/email-images", label: "Email Images", icon: ImageUp },
    ],
  },
];

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

function Links({ isAdmin, permissions, onNavigate }: Access & { onNavigate?: () => void }) {
  const pathname = usePathname();
  const uid = useId();
  return (
    <nav aria-label="Admin" className="flex flex-col gap-5">
      {groups.map((group, index) => {
        const items = group.items.filter((i) => (i.area ? allows(permissions, i.area, "read") : isAdmin));
        if (!items.length) return null;
        const id = `${uid}-group-${index}`;
        return (
          <div key={group.label} role="group" aria-labelledby={id}>
            <p id={id} data-nav-label className="mb-1 truncate px-3 font-ui text-[13px] font-semibold text-muted">
              {group.label}
            </p>
            <ul className="flex flex-col gap-0.5">
              {items.map((item) => {
                const active = item.exact ? pathname === item.href : under(pathname, item.href) || Boolean(item.also && under(pathname, item.also));
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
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
          onClick={onNavigate}
          className="flex h-11 items-center gap-3 rounded-md px-3 font-ui text-[15px] font-semibold whitespace-nowrap text-body transition-colors duration-120 ease-standard hover:bg-sunken hover:text-ink"
        >
          <ChevronLeft aria-hidden className="size-5 shrink-0 stroke-[1.75] text-muted" />
          <span data-nav-label className="min-w-0 truncate">Back to the Hub</span>
        </Link>
      </div>
    </nav>
  );
}

export function AdminSidebarNav(access: Access) {
  return <Links {...access} />;
}

export function AdminMobileNav({ roleName, ...access }: Access & { roleName: string }) {
  return (
    <Dialog>
      <DialogTrigger aria-label="Open admin menu" className="grid size-10 place-items-center rounded-md text-ink hover:bg-sunken">
        <MenuIcon aria-hidden className="size-5 stroke-[1.75]" />
      </DialogTrigger>
      <DialogContent title="Admin portal" side="sheet">
        <ViewSwitch current="admin" />
        <RoleLine roleName={roleName} className="mt-2 mb-5" />
        <Links {...access} />
      </DialogContent>
    </Dialog>
  );
}

import {
  BadgePercent,
  Bell,
  BookMarked,
  BookOpen,
  ChartNoAxesCombined,
  CircleQuestionMark,
  FileDown,
  House,
  ImageUp,
  KeyRound,
  Link2,
  MailCheck,
  MessagesSquare,
  PlaneTakeoff,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sun,
  Tags,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { allows, allowsAny, hasFullAccess, type ModuleKey, type Permissions } from "@/lib/permissions";

/**
 * The Admin menu, and what its Simple version shows. Only tidiness: what a
 * person may open is decided by their permissions, never here.
 */

/** An item shows when the role can view its area; the ones without an area are for admins only. */
export type AdminMenuItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  area?: ModuleKey;
  /** Another address that belongs to this item. */
  also?: string;
  /** Part of everyday work for everyone who can open it. */
  daily?: true;
  /** Set up once and left alone, so never everyday. */
  setup?: true;
};
export type AdminMenuGroup = { label: string; items: AdminMenuItem[] };

const GROUPS: AdminMenuGroup[] = [
  {
    label: "Every day",
    items: [
      { href: "/admin/my-day", label: "My day", area: "quotes", icon: Sun, daily: true },
      { href: "/admin/quotes", label: "Quotes", area: "quotes", icon: MessagesSquare, daily: true },
      { href: "/admin/agents", label: "Agents", area: "agents", icon: UserRound, daily: true },
      { href: "/admin/notifications", label: "Notifications", area: "notifications", icon: Bell, daily: true },
      { href: "/admin/home", label: "Home", area: "home", icon: House, daily: true },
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
    label: "Learning",
    items: [
      { href: "/admin/courses", label: "Courses", area: "courses", icon: BookOpen, also: "/admin/lessons" },
      { href: "/admin/categories", label: "Categories", area: "categories", icon: Tags },
    ],
  },
  {
    label: "Numbers",
    items: [
      { href: "/admin/overview", label: "Overview", area: "overview", icon: ChartNoAxesCombined },
      { href: "/admin/reports", label: "Reports", area: "reports", icon: MailCheck },
    ],
  },
  {
    label: "People",
    items: [
      { href: "/admin/groups", label: "Groups", area: "groups", icon: Users },
      { href: "/admin/team", label: "Team", icon: ShieldCheck },
      { href: "/admin/roles", label: "Roles", icon: KeyRound },
    ],
  },
  {
    label: "Settings and tools",
    items: [
      { href: "/admin/quotes/daily-email", label: "Quote settings", area: "quotes", icon: Settings, setup: true },
      { href: "/admin/tools/pdf-optimizer", label: "PDF Optimizer", icon: FileDown, setup: true },
      { href: "/admin/tools/email-images", label: "Email Images", icon: ImageUp, setup: true },
    ],
  },
];

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

/**
 * What the menu shows. Simple keeps the everyday areas: the daily five, and,
 * for a role that does not hold everything, the areas it writes in (a content
 * manager's editors are their every day). A role left with none keeps them all.
 * The page that is open always has its line. `shorter`: Simple leaves something
 * out for this role, so the choice between the two is worth offering.
 */
export function adminMenu({ isAdmin, permissions, advanced, pathname }: { isAdmin: boolean; permissions: Permissions; advanced: boolean; pathname: string }) {
  const mine = GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => (i.area ? allows(permissions, i.area, "read") : isAdmin)) }));
  const all = mine.flatMap((g) => g.items);
  const whole = hasFullAccess(permissions);
  const everyday = all.filter((i) => i.daily || (!whole && !i.setup && i.area && allowsAny(permissions, i.area, "create", "update")));
  const simple = everyday.length ? everyday : all;
  // The longest address wins, so the quote settings do not light up "Quotes" as well.
  const active = all
    .filter((i) => under(pathname, i.href) || (i.also && under(pathname, i.also)))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return {
    groups: mine.map((g) => ({ ...g, items: advanced ? g.items : g.items.filter((i) => i === active || simple.includes(i)) })).filter((g) => g.items.length),
    active: active?.href ?? null,
    shorter: simple.length < all.length,
  };
}

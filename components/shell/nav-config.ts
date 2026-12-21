import {
  BadgePercent,
  BookOpen,
  CircleQuestionMark,
  FileDown,
  FolderOpen,
  GraduationCap,
  House,
  MessagesSquare,
  PlaneTakeoff,
  ShoppingBag,
  UserRound,
  Wrench,
  type LucideIcon,
} from "lucide-react";

/**
 * The one list every navigation surface reads: the desktop sidebar, the phone
 * tab bar and its "More" sheet, and the module tiles on Home. Add a module
 * here and it appears everywhere.
 */
export type HubNavItem = {
  id: "home" | "learning" | "fam" | "offers" | "quotes" | "books" | "marketing" | "tools" | "essentials" | "faqs" | "profile";
  href: string;
  label: string;
  /** One plain sentence under the label on Home and in the More sheet. */
  description: string;
  icon: LucideIcon;
  /** Path prefixes that count as "inside" this module. Defaults to href. */
  match?: string[];
  /** Opens another site in a new tab. */
  external?: boolean;
  /** What Home counts on this tile: singular and plural. */
  countNoun?: [string, string];
  /** Shorter name for the bottom bar, where five tabs share the width. */
  tabLabel?: string;
  /** A short word beside the label, such as "New". */
  badge?: string;
  /** The bottom bar shows these as tabs; everything else lives in the More sheet. */
  mobile: "tab" | "more";
};

const ITEMS: HubNavItem[] = [
  { id: "home", href: "/dashboard", label: "Home", description: "Everything in one place.", icon: House, mobile: "tab" },
  {
    id: "learning",
    href: "/courses",
    label: "Learning",
    // Five equal tabs leave no room for the full word on a phone.
    tabLabel: "Learn",
    description: "Masterclasses and your certificates.",
    icon: GraduationCap,
    match: ["/courses", "/learn", "/progress", "/certificates", "/resources"],
    countNoun: ["masterclass", "masterclasses"],
    mobile: "tab",
  },
  { id: "fam", href: "/fam-trips", label: "FAM Trips", tabLabel: "Trips", description: "Come and see Costa Rica with us.", icon: PlaneTakeoff, countNoun: ["trip", "trips"], mobile: "tab" },
  { id: "offers", href: "/offers", label: "Current Offers", description: "Deals you can sell right now.", icon: BadgePercent, countNoun: ["offer", "offers"], mobile: "more" },
  { id: "quotes", href: "/quotes", label: "Quotes", description: "Ask for a quote and follow it with our team.", icon: MessagesSquare, mobile: "more" },
  { id: "books", href: "/books", label: "Books", description: "Guides to read page by page.", icon: BookOpen, match: ["/books", "/read"], countNoun: ["book", "books"], mobile: "more" },
  { id: "marketing", href: "/marketing", label: "Marketing Assets", description: "Photos, videos and materials for your clients.", icon: FolderOpen, mobile: "more" },
  { id: "essentials", href: "/travel-essentials", label: "Travel Essentials", description: "Packing lists to shop from or share with clients.", icon: ShoppingBag, badge: "New", mobile: "more" },
  { id: "tools", href: "/tools", label: "Tools", description: "Small helpers for your work with clients.", icon: Wrench, countNoun: ["tool", "tools"], mobile: "more" },
  { id: "faqs", href: "/faqs", label: "FAQs", description: "Short answers to common questions.", icon: CircleQuestionMark, mobile: "more" },
  { id: "profile", href: "/profile", label: "Profile", description: "Your name, agency and sign-in details.", icon: UserRound, mobile: "tab" },
];

/** What is inside Tools. Add a tool here and it appears on the Tools page. */
export const HUB_TOOLS: { href: string; label: string; description: string; icon: LucideIcon }[] = [
  { href: "/tools/pdf-optimizer", label: "PDF Optimizer", description: "Make a PDF small enough to email. Your files stay on your computer.", icon: FileDown },
];

/** Items in display order. */
export const HUB_NAV: HubNavItem[] = ITEMS.filter((i) => !i.external || i.href);

/** Modules shown as tiles on Home: everything except Home itself and Profile. */
export const HOME_MODULES = HUB_NAV.filter((i) => i.id !== "home" && i.id !== "profile");

export function isNavActive(pathname: string, item: HubNavItem) {
  if (item.external) return false;
  const prefixes = item.match ?? [item.href];
  return prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** True when the current page belongs to one of the modules inside the More sheet. */
export function isMoreActive(pathname: string) {
  return HUB_NAV.some((i) => i.mobile === "more" && isNavActive(pathname, i)) || pathname.startsWith("/admin");
}

/** Each module keeps its brand colour as a soft tint behind its icon. */
export const MODULE_TINT: Record<HubNavItem["id"], string> = {
  home: "bg-sunken",
  learning: "bg-lime/20",
  fam: "bg-turquoise/15",
  offers: "bg-sunset/20",
  quotes: "bg-turquoise/15",
  books: "bg-toucan/30",
  marketing: "bg-rose/15",
  tools: "bg-lime/20",
  essentials: "bg-sunset/20",
  faqs: "bg-olive/15",
  profile: "bg-sunken",
};

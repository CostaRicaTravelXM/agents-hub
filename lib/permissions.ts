/**
 * Roles and permissions for Admin. Pure: the server, the browser and the tests
 * all read the same list of areas and actions. The database enforces the same
 * rules in has_permission() (supabase/migrations/20261211000002_roles.sql).
 */

export const ACTIONS = ["read", "create", "update", "delete"] as const;
export type Action = (typeof ACTIONS)[number];

export const ACTION_LABEL: Record<Action, string> = { read: "View", create: "Create", update: "Edit", delete: "Delete" };

export type ModuleKey = "overview" | "reports" | "courses" | "categories" | "agents" | "groups" | "quotes" | "notifications" | "fam_trips" | "offers" | "books" | "links" | "faqs" | "travel_essentials" | "home";

export type ModuleDef = {
  key: ModuleKey;
  label: string;
  /** What the area covers, shown under its name in the permissions table. */
  hint: string;
  /** Where the area lives in Admin. */
  href: string;
  /** The actions that mean something here. The others are not offered. */
  actions: readonly Action[];
  /** Wording for an action when the generic one would mislead. */
  actionLabel?: Partial<Record<Action, string>>;
};

export type ModuleGroup = { label: string; modules: ModuleDef[] };

const ALL = ACTIONS;

export const MODULE_GROUPS: ModuleGroup[] = [
  {
    label: "Insights",
    modules: [
      { key: "overview", label: "Overview", hint: "The learning numbers and the spreadsheet exports.", href: "/admin/overview", actions: ["read"] },
      { key: "reports", label: "Reports", hint: "Scheduled email reports. Edit includes sending one now.", href: "/admin/reports", actions: ALL },
    ],
  },
  {
    label: "Learning",
    modules: [
      { key: "courses", label: "Courses", hint: "Courses with their modules, lessons, quizzes and files.", href: "/admin/courses", actions: ALL },
      { key: "categories", label: "Categories", hint: "The topics and destinations courses are filed under.", href: "/admin/categories", actions: ALL },
    ],
  },
  {
    label: "People",
    modules: [
      {
        key: "agents",
        label: "Agents",
        hint: "Every account, with its progress and certificates.",
        href: "/admin/agents",
        actions: ["read", "create"],
        actionLabel: { create: "Invite" },
      },
      { key: "groups", label: "Groups", hint: "Groups, their members and invite links.", href: "/admin/groups", actions: ALL },
    ],
  },
  {
    label: "Sales",
    modules: [
      {
        key: "quotes",
        label: "Quotes",
        hint: "Quote requests from advisors. Edit includes replying, sending the quote and changing the stage.",
        href: "/admin/quotes",
        actions: ["read", "update"],
        actionLabel: { update: "Answer" },
      },
      {
        key: "notifications",
        label: "Notifications",
        hint: "Messages sent to every advisor or to groups, in the Hub and by email.",
        href: "/admin/notifications",
        actions: ["read", "create"],
        actionLabel: { create: "Send" },
      },
    ],
  },
  {
    label: "Hub content",
    modules: [
      {
        key: "home",
        label: "Home",
        hint: "The first page advisors see: its two banners and the order of its sections.",
        href: "/admin/home",
        actions: ["read", "update"],
      },
      { key: "fam_trips", label: "FAM Trips", hint: "Familiarisation trips agents can apply for.", href: "/admin/fam-trips", actions: ALL },
      { key: "offers", label: "Offers", hint: "Current offers and their files.", href: "/admin/offers", actions: ALL },
      { key: "books", label: "Books", hint: "PDF guides agents read page by page.", href: "/admin/books", actions: ALL },
      { key: "links", label: "Links", hint: "Marketing links and shared folders.", href: "/admin/links", actions: ALL },
      { key: "travel_essentials", label: "Travel Essentials", hint: "Amazon packing-list collections: the guides, covers and links.", href: "/admin/travel-essentials", actions: ALL },
      { key: "faqs", label: "FAQs", hint: "Questions and answers for advisors, and their categories.", href: "/admin/faqs", actions: ALL },
    ],
  },
];

export const MODULES: ModuleDef[] = MODULE_GROUPS.flatMap((g) => g.modules);

export type Permissions = Partial<Record<ModuleKey, Action[]>>;

/** Everything, as held by admins. */
export const FULL_ACCESS: Permissions = Object.fromEntries(MODULES.map((m) => [m.key, [...m.actions]]));

/**
 * Cleans a permissions object from the database or a form: unknown areas and
 * actions are dropped, and anyone who can create, edit or delete can also view.
 */
export function normalizePermissions(input: unknown): Permissions {
  const out: Permissions = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const m of MODULES) {
    const raw = (input as Record<string, unknown>)[m.key];
    if (!Array.isArray(raw)) continue;
    const picked = m.actions.filter((a) => raw.includes(a));
    if (!picked.length) continue;
    out[m.key] = picked.includes("read") ? picked : (["read", ...picked] as Action[]);
  }
  return out;
}

export function allows(permissions: Permissions, module: ModuleKey, action: Action) {
  return Boolean(permissions[module]?.includes(action));
}

export function allowsAny(permissions: Permissions, module: ModuleKey, ...actions: Action[]) {
  return actions.some((a) => allows(permissions, module, a));
}

/** The areas this role can open, in menu order. */
export function readableModules(permissions: Permissions) {
  return MODULES.filter((m) => allows(permissions, m.key, "read"));
}

/** True when the role can add or change content somewhere, which is what an upload needs. */
export function canUpload(permissions: Permissions) {
  return MODULES.some((m) => allowsAny(permissions, m.key, "create", "update"));
}

/** Every action in every area, as admins hold it. */
export function hasFullAccess(permissions: Permissions) {
  return MODULES.every((m) => m.actions.every((a) => allows(permissions, m.key, a)));
}

/** "Full access", "View only", "No access" or the areas by name, for lists. */
export function summarizePermissions(permissions: Permissions) {
  const open = readableModules(permissions);
  if (!open.length) return "No access to Admin";
  if (hasFullAccess(permissions)) return "Full access";
  const names = open.map((m) => m.label).join(", ");
  const viewOnly = open.every((m) => (permissions[m.key] ?? []).length === 1);
  return viewOnly ? `View only: ${names}` : names;
}

/** Which area an Admin page belongs to, from its address. */
export function moduleForPath(pathname: string): ModuleKey | null {
  if (pathname.startsWith("/admin/lessons")) return "courses";
  const hit = MODULES.find((m) => pathname === m.href || pathname.startsWith(`${m.href}/`));
  return hit?.key ?? null;
}

export function actionLabel(module: ModuleDef, action: Action) {
  return module.actionLabel?.[action] ?? ACTION_LABEL[action];
}

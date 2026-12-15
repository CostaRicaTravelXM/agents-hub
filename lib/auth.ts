import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/database.types";
import { FULL_ACCESS, allows, normalizePermissions, readableModules, type Action, type ModuleKey, type Permissions } from "@/lib/permissions";

export type Profile = Tables<"profiles">;
export type Viewer = {
  id: string;
  email: string;
  profile: Profile;
  /** What this account may do in Admin. Empty for agents. */
  permissions: Permissions;
  /** The role's name as an admin sees it: "Admin", "Content manager", or a custom role. */
  roleName: string;
  /** The advisor profile ("Complete your profile") is done. Nothing is gated on it yet. */
  profileCompleted: boolean;
  /** That profile has reached Zoho CRM. */
  profileSynced: boolean;
};

/** The signed-in user and their profile, memoised per request. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const id = claims?.claims?.sub;
  if (!id) return null;
  const [{ data: profile }, { data: verification }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", id).maybeSingle(),
    supabase.from("agent_verifications").select("status, crm_synced_at").eq("user_id", id).maybeSingle(),
  ]);
  if (!profile) return null;
  const completion = { profileCompleted: verification?.status === "approved", profileSynced: Boolean(verification?.crm_synced_at) };
  if (profile.role === "agent") return { id, email: profile.email, profile, permissions: {}, roleName: ROLE_LABEL.agent, ...completion };
  if (profile.role === "admin") return { id, email: profile.email, profile, permissions: FULL_ACCESS, roleName: ROLE_LABEL.admin, ...completion };
  // The team: the built-in content manager, or a custom role an admin defined.
  const roles = supabase.from("hub_roles").select("name, permissions");
  const { data: role } = await (profile.hub_role_id ? roles.eq("id", profile.hub_role_id) : roles.eq("system_key", "content_manager")).maybeSingle();
  return { id, email: profile.email, profile, permissions: normalizePermissions(role?.permissions), roleName: role?.name ?? ROLE_LABEL.content_manager, ...completion };
});

export async function requireViewer(next?: string): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect(`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  return viewer;
}

/** True until the account has a full name and has answered the agency question once. */
export function needsWelcome(profile: Pick<Profile, "first_name" | "last_name" | "hub_onboarded_at"> | null | undefined) {
  return !profile?.first_name || !profile?.last_name || !profile?.hub_onboarded_at;
}

/**
 * Gate for a page only advisors with a completed profile may open. Not used
 * anywhere yet: add it to a page to turn the gate on. TravelXM staff always pass.
 */
export async function requireCompletedProfile(next?: string): Promise<Viewer> {
  const viewer = await requireViewer(next);
  if (!viewer.profileCompleted && !isStaff(viewer.profile)) redirect(`/profile/complete${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  return viewer;
}

export function isStaff(profile: Pick<Profile, "role"> | null | undefined) {
  return profile?.role === "admin" || profile?.role === "content_manager";
}

export function isAdmin(profile: Pick<Profile, "role"> | null | undefined) {
  return profile?.role === "admin";
}

export async function requireStaff(): Promise<Viewer> {
  const viewer = await requireViewer("/admin");
  if (!isStaff(viewer.profile)) redirect("/dashboard");
  return viewer;
}

export async function requireAdmin(): Promise<Viewer> {
  const viewer = await requireViewer("/admin");
  if (!isAdmin(viewer.profile)) redirect("/admin");
  return viewer;
}

/** May this account do this in this area of Admin? Admins always can. */
export function can(viewer: Pick<Viewer, "permissions"> | null | undefined, module: ModuleKey, action: Action) {
  return Boolean(viewer && allows(viewer.permissions, module, action));
}

/** Where a team member lands in Admin: the first area their role can open. */
export function adminHome(viewer: Pick<Viewer, "permissions">) {
  return readableModules(viewer.permissions)[0]?.href ?? "/admin";
}

/**
 * Gate for an Admin page. Without the permission the visitor goes to the first
 * area they can open; /admin itself explains when there is none.
 */
export async function requirePermission(module: ModuleKey, action: Action = "read"): Promise<Viewer> {
  const viewer = await requireStaff();
  if (!can(viewer, module, action)) redirect(can(viewer, module, "read") ? moduleHref(module) : adminHome(viewer));
  return viewer;
}

function moduleHref(module: ModuleKey) {
  return readableModules(FULL_ACCESS).find((m) => m.key === module)?.href ?? "/admin";
}

export const ROLE_LABEL: Record<Profile["role"], string> = {
  agent: "Travel agent",
  content_manager: "Content manager",
  admin: "Admin",
};

import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { ROLE_LABEL } from "@/lib/auth";
import { normalizePermissions, summarizePermissions, type Permissions } from "@/lib/permissions";

export type RoleRow = {
  id: string;
  name: string;
  description: string | null;
  systemKey: "admin" | "content_manager" | "agent" | null;
  permissions: Permissions;
};

const ORDER = { admin: 0, content_manager: 1, agent: 3 } as const;

/** Every role, built-in first (Admin, Content manager), then custom ones by name, Travel agent last. */
export async function listRoles(): Promise<RoleRow[]> {
  const { data, error } = await createServiceClient().from("hub_roles").select("id, name, description, system_key, permissions").order("name");
  if (error) throw error;
  const rank = (k: string | null) => (k ? ORDER[k as keyof typeof ORDER] : 2);
  return (data ?? [])
    .map((r) => ({ id: r.id, name: r.name, description: r.description, systemKey: r.system_key as RoleRow["systemKey"], permissions: normalizePermissions(r.permissions) }))
    .sort((a, b) => rank(a.systemKey) - rank(b.systemKey) || a.name.localeCompare(b.name));
}

/** The value a role picker sends: the built-in key, or a custom role's id. */
export const roleValue = (r: Pick<RoleRow, "id" | "systemKey">) => r.systemKey ?? r.id;

/** The picker value an account currently holds. */
export const profileRoleValue = (p: { role: string; hub_role_id: string | null }) => p.hub_role_id ?? p.role;

export type ResolvedRole = { role: "agent" | "content_manager" | "admin"; hubRoleId: string | null; label: string };

/** Turns a picker value into what is stored on the profile. Null when the role no longer exists. */
export async function resolveRole(value: string): Promise<ResolvedRole | null> {
  if (value === "agent" || value === "content_manager" || value === "admin") return { role: value, hubRoleId: null, label: ROLE_LABEL[value] };
  if (!/^[0-9a-f-]{36}$/i.test(value)) return null;
  const { data } = await createServiceClient().from("hub_roles").select("id, name, system_key").eq("id", value).maybeSingle();
  if (!data) return null;
  if (data.system_key) return { role: data.system_key as ResolvedRole["role"], hubRoleId: null, label: data.name };
  return { role: "content_manager", hubRoleId: data.id, label: data.name };
}

/** Role names by id, for lists that show what each person holds. */
export async function roleNames(): Promise<Map<string, string>> {
  const { data } = await createServiceClient().from("hub_roles").select("id, name").is("system_key", null);
  return new Map((data ?? []).map((r) => [r.id, r.name]));
}

export function roleLabel(p: { role: "agent" | "content_manager" | "admin"; hub_role_id: string | null }, names: Map<string, string>) {
  return (p.hub_role_id && names.get(p.hub_role_id)) || ROLE_LABEL[p.role];
}

/** Choices for a role picker, with a short line on what each role can do. */
export function roleOptions(roles: RoleRow[], opts: { includeAgent: boolean }) {
  return roles
    .filter((r) => opts.includeAgent || r.systemKey !== "agent")
    .map((r) => ({
      value: roleValue(r),
      label: r.name,
      summary: r.systemKey === "agent" ? "the Hub only, no Admin" : r.systemKey === "admin" ? "everything, including the team and roles" : summarizePermissions(r.permissions),
    }));
}

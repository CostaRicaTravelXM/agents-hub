"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { adminClient, fail, uuid, type Result } from "@/lib/actions";
import { normalizePermissions } from "@/lib/permissions";
import { staleSave, updateOpened, type Saved } from "@/lib/hub/stale-save";
import type { Json } from "@/lib/database.types";

const roleSchema = z.object({
  name: z.string().trim().min(2, "Give the role a name.").max(60, "Keep the name under 60 characters."),
  description: z
    .string()
    .trim()
    .max(300, "Keep the description under 300 characters.")
    .transform((v) => v || null),
  permissions: z.unknown().transform(normalizePermissions),
});
export type RoleInput = z.input<typeof roleSchema>;

const nameTaken = (message: string) => /hub_roles_name_idx|duplicate key/i.test(message);

/**
 * Admins only. Creates a role, or changes one: a custom role fully, Content manager
 * in what it can do. Admin and Travel agent cannot be changed (the database refuses too).
 */
export async function saveRole(id: string | null, input: RoleInput, openedAt: string | null = null): Promise<Saved<{ id: string }>> {
  try {
    const { supabase, viewer } = await adminClient();
    const v = roleSchema.parse(input);
    const permissions = v.permissions as Json;
    if (id) {
      const { data: role, error: e0 } = await supabase.from("hub_roles").select("system_key").eq("id", uuid.parse(id)).maybeSingle();
      if (e0) throw e0;
      if (!role) return staleSave("gone");
      if (role.system_key === "admin" || role.system_key === "agent") return { ok: false, error: "This built-in role cannot be changed." };
      const saved = await updateOpened(supabase, "hub_roles", id, openedAt, { name: v.name, description: v.description, permissions });
      if (!saved.ok) return saved;
      refresh();
      return { ...saved, data: { id } };
    }
    const { data, error } = await supabase
      .from("hub_roles")
      .insert({ name: v.name, description: v.description, permissions, created_by: viewer.id })
      .select("id")
      .single();
    if (error) throw error;
    refresh();
    return { ok: true, data: { id: data.id } };
  } catch (e) {
    const r = fail(e);
    return nameTaken(r.error) ? { ...r, error: "Another role already has that name." } : r;
  }
}

/** Admins only. A role still held by someone is kept: move those people to another role first. */
export async function deleteRole(id: string): Promise<Result> {
  try {
    const { supabase } = await adminClient();
    const roleId = uuid.parse(id);
    const { count } = await supabase.from("profiles").select("id", { count: "exact", head: true }).eq("hub_role_id", roleId);
    if (count) {
      return { ok: false, error: `${count} ${count === 1 ? "person holds" : "people hold"} this role. Give them another role first, then delete it.` };
    }
    const { error } = await supabase.from("hub_roles").delete().eq("id", roleId);
    if (error) return { ok: false, error: /built-in/i.test(error.message) ? "Built-in roles cannot be deleted." : error.message };
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

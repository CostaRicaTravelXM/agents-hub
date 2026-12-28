"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, permClient, staffClient, uuid, type Result } from "@/lib/actions";
import { moveInOrder, sortByOrder } from "@/lib/hub/faqs";
import { savedReplySchema } from "@/lib/hub/saved-replies";

/** The staff workday in Admin: what each person chose to see first, and the team's saved replies. */

const prefs = z.object({ quotes_view: z.enum(["board", "list"]).optional(), quotes_scope: z.enum(["mine", "everyone"]).optional(), menu: z.enum(["simple", "advanced"]).optional() });

/** Keeps the choice on the account, so it is the same on every computer. */
export async function saveStaffPrefs(input: z.input<typeof prefs>): Promise<Result> {
  try {
    const { supabase, viewer } = await staffClient();
    const { error } = await supabase.from("hub_staff_prefs").upsert({ user_id: viewer.id, ...prefs.parse(input) });
    if (error) throw error;
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

const REPLIES = "/admin/quotes/saved-replies";

export async function saveSavedReply(id: string | null, input: z.input<typeof savedReplySchema>): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const values = savedReplySchema.parse(input);
    // A new one goes last.
    const { data: last } = id ? { data: null } : await supabase.from("hub_saved_replies").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
    const { error } = id
      ? await supabase.from("hub_saved_replies").update(values).eq("id", uuid.parse(id)).select("id").single()
      : await supabase.from("hub_saved_replies").insert({ ...values, sort_order: (last?.sort_order ?? -1) + 1 });
    if (error) throw error;
    revalidatePath(REPLIES);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteSavedReply(id: string): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const { error } = await supabase.from("hub_saved_replies").delete().eq("id", uuid.parse(id));
    if (error) throw error;
    revalidatePath(REPLIES);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function moveSavedReply(id: string, direction: "up" | "down"): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const { data, error } = await supabase.from("hub_saved_replies").select("id, sort_order, created_at");
    if (error) throw error;
    const next = moveInOrder(sortByOrder(data).map((r) => r.id), uuid.parse(id), z.enum(["up", "down"]).parse(direction));
    const saved = await Promise.all((next ?? []).map((reply, i) => supabase.from("hub_saved_replies").update({ sort_order: i }).eq("id", reply)));
    const failed = saved.find((r) => r.error);
    if (failed?.error) throw failed.error;
    revalidatePath(REPLIES);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

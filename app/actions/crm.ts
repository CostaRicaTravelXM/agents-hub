"use server";

import { after } from "next/server";
import { refresh } from "next/cache";
import { z } from "zod";
import { fail, permClient, uuid, type Result } from "@/lib/actions";
import { sendCrmNow } from "@/lib/hub/crm-retry";

/**
 * Admin → Agents → an advisor → "Try again": sends the sign-up lead or the
 * completed profile to Zoho CRM again after it gave up. The database checks the
 * permission once more (hub_crm_retry) and puts the send back at its first try;
 * the send itself runs after this answer, so nobody waits on Zoho.
 */
export async function retryCrmSend(userId: string, kind: "lead" | "profile"): Promise<Result> {
  try {
    const { supabase } = await permClient("agents", "create");
    const id = uuid.parse(userId);
    const which = z.enum(["lead", "profile"]).parse(kind);
    const { error } = await supabase.rpc("hub_crm_retry", { p_user: id, p_kind: which });
    if (error) throw error;
    after(() => sendCrmNow(id, which));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

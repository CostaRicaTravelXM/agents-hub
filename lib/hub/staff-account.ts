import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import type { HubAccount, ZohoPerson } from "@/lib/hub/advisor-lookup";
import { PLACEHOLDER_COMPANY } from "@/lib/zoho/fields";

/**
 * The Hub account an address belongs to (main address first, then a second
 * address), with what the team needs to see before creating a request for it.
 */
export async function findHubAccount(email: string): Promise<HubAccount | null> {
  const supabase = createServiceClient();
  const { data: hit } = await supabase.rpc("hub_find_account_by_email", { p_email: email });
  const found = hit?.[0];
  if (!found) return null;
  const [{ data: p }, { data: v }, { data: auth }, { data: open }] = await Promise.all([
    supabase.from("profiles").select("id, email, first_name, last_name, full_name, company, role").eq("id", found.user_id).maybeSingle(),
    supabase.from("agent_verifications").select("status").eq("user_id", found.user_id).maybeSingle(),
    supabase.auth.admin.getUserById(found.user_id),
    supabase.from("hub_quote_requests").select("id, title, status").eq("agent_id", found.user_id).not("status", "in", "(completed,lost,cancelled)").order("last_activity_at", { ascending: false }).limit(5),
  ]);
  if (!p) return null;
  const bannedUntil = (auth?.user as { banned_until?: string | null } | null | undefined)?.banned_until;
  return {
    id: p.id,
    email: p.email,
    firstName: p.first_name ?? "",
    lastName: p.last_name ?? "",
    company: p.company ?? "",
    role: p.role,
    disabled: Boolean(bannedUntil && new Date(bannedUntil).getTime() > Date.now()),
    verified: v?.status === "approved",
    matched: found.matched === "secondary" ? "secondary" : "primary",
    openRequests: open ?? [],
  };
}

export type NewAdvisor = { email: string; firstName: string; lastName: string; company: string; zoho: ZohoPerson | null };

/**
 * The team creates the account for an advisor who wrote by email. No password
 * and no welcome email: the one email they get is about their quote. The
 * address counts as confirmed, because someone at TravelXM vouches for it.
 *
 * Pressed twice, or raced by a second team member: the account that exists is
 * returned, never a second one (Supabase Auth refuses a repeated address).
 */
export async function createAdvisorAccount(input: NewAdvisor, staffId: string): Promise<{ ok: true; userId: string; created: boolean } | { ok: false; error: string }> {
  const supabase = createServiceClient();
  const first = input.firstName.trim();
  const last = input.lastName.trim();
  const typed = input.company.trim();
  const company = typed.toLowerCase() === PLACEHOLDER_COMPANY.toLowerCase() ? "" : typed;
  const { data, error } = await supabase.auth.admin.createUser({
    email: input.email,
    email_confirm: true,
    // Read by the handle_new_user() trigger into public.profiles. hub_signup: the
    // name is known, so the advisor is not sent through "finish your account".
    user_metadata: { first_name: first, last_name: last, full_name: `${first} ${last}`.trim(), company: company || null, is_independent: false, hub_signup: true, staff_created: true },
  });
  let userId = data?.user?.id ?? null;
  let created = Boolean(userId);
  if (!userId) {
    const existing = await findHubAccount(input.email);
    if (!existing) {
      console.error("createAdvisorAccount", error?.code ?? error?.message);
      return { ok: false, error: "The account could not be created. Nothing was saved: please try again." };
    }
    if (existing.role !== "agent") return { ok: false, error: "This address belongs to someone on the TravelXM team." };
    userId = existing.id;
    created = false;
  }
  if (created) {
    const { error: saved } = await supabase.from("agent_verifications").upsert(
      {
        user_id: userId,
        staff_created_by: staffId,
        staff_created_at: new Date().toISOString(),
        ...(company ? { answers: { company } } : {}),
        // Zoho already knows this person: the account is linked to that record.
        ...(input.zoho ? { zoho_module: input.zoho.module, zoho_record_id: input.zoho.id } : {}),
      },
      { onConflict: "user_id", ignoreDuplicates: true },
    );
    if (saved) console.error("createAdvisorAccount verification", saved.message);
  }
  return { ok: true, userId, created };
}

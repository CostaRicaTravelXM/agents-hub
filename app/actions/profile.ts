"use server";

import { redirect } from "next/navigation";
import { refresh, revalidatePath } from "next/cache";
import { z } from "zod";
import { after } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { AGENCY_MODELS, ANSWER_KEYS, OTHER, PARTNER_TYPES, cleanAnswers, missingAnswers, normalizeUrl, type ProfileAnswers } from "@/lib/hub/profile-requirements";
import { emailConfirmed, findCrmProfile, listHostAgencies, syncProfileToCrm } from "@/lib/hub/profile-sync";
import { zohoConfigured } from "@/lib/zoho/client";
import { getViewer } from "@/lib/auth";
import { safeNext } from "@/lib/utils";
import type { FormState } from "@/app/actions/auth";

const schema = z.object({
  full_name: z.string().trim().min(2, "Enter your full name").max(120),
  company: z.string().trim().max(160).optional().transform((v) => v || null),
  is_independent: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
  job_title: z.string().trim().max(120).optional().transform((v) => v || null),
  country: z.string().trim().max(80).optional().transform((v) => v || null),
  phone: z
    .string()
    .trim()
    .max(40)
    .regex(/^[+()\d\s.-]*$/, "Use digits, spaces and + only")
    .optional()
    .transform((v) => v || null),
  next: z.string().optional(),
});

function toErrors(e: z.ZodError) {
  const out: Record<string, string> = {};
  for (const i of e.issues) out[String(i.path[0])] ??= i.message;
  return out;
}

export async function saveProfile(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: toErrors(parsed.error) };
  const { next, ...values } = parsed.data;
  if (values.is_independent) values.company = null;
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ ...values, onboarded_at: viewer.profile.onboarded_at ?? new Date().toISOString() })
    .eq("id", viewer.id);
  if (error) return { error: error.message };
  if (next !== undefined) redirect(safeNext(next));
  refresh();
  return { message: "Profile saved." };
}

/* ------------------------------------------------------------------ complete your profile */

const PHONE = /^[+()\d\s.-]{7,30}$/;
const LOGO_PATH = /^[0-9a-f-]{36}\/logo-\d+\.(png|jpg|jpeg|webp)$/;

/**
 * "Complete your profile": the questions of the old Zoho form. The form only
 * asks what Zoho CRM does not already know, so the check runs on Zoho's answers
 * with the typed ones on top. Completed on submit; Zoho is updated afterwards.
 */
export async function completeProfile(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  const next = safeNext(String(formData.get("next") ?? ""), "/profile/complete");
  if (viewer.profileCompleted) redirect(next);

  const raw = Object.fromEntries([...formData].filter(([, v]) => typeof v === "string")) as Record<string, string>;
  if (raw.consortium === OTHER) raw.consortium = raw.consortium_other ?? "";
  const typed = cleanAnswers(raw);
  delete typed.host_agency_id;
  const fe: Record<string, string> = {};

  for (const key of ["website", "linkedin"] as const) {
    if (!typed[key]) continue;
    const url = normalizeUrl(typed[key]);
    if (!url) fe[key] = key === "linkedin" ? "Paste the link to your LinkedIn page, or leave this empty" : "Enter a web address, like youragency.com";
    else if (key === "linkedin" && !/(^|\.)linkedin\.com$/i.test(new URL(url).hostname)) fe[key] = "This is not a LinkedIn link. Leave it empty if you have none";
    else typed[key] = url;
  }
  for (const key of ["phone", "mobile"] as const) {
    if (typed[key] && !PHONE.test(typed[key])) fe[key] = "Use digits, spaces and + only, with the country code";
  }
  if (typed.partner_type && !(PARTNER_TYPES as readonly string[]).includes(typed.partner_type)) delete typed.partner_type;
  if (typed.agency_model && !(AGENCY_MODELS as readonly string[]).includes(typed.agency_model)) delete typed.agency_model;
  for (const key of ["host_affiliated", "consortium_affiliated", "seller_license_required"] as const) {
    if (typed[key] && typed[key] !== "yes" && typed[key] !== "no") delete typed[key];
  }
  // A follow-up only counts when its question says yes.
  if (typed.host_affiliated === "no") delete typed.host_agency;
  if (typed.consortium_affiliated === "no") delete typed.consortium;
  if (typed.seller_license_required === "no") delete typed.license_number;
  for (const key of ANSWER_KEYS) if (typed[key] && typed[key].length > 255) fe[key] ??= "Keep this under 255 characters";

  // An agency picked from the list is linked to its Zoho account; any other name becomes a new one.
  if (typed.host_agency) {
    const wanted = typed.host_agency.toLowerCase();
    const match = (await listHostAgencies()).find((a) => a.name.toLowerCase() === wanted);
    if (match) {
      typed.host_agency = match.name;
      typed.host_agency_id = match.id;
    }
  }

  // What Zoho already knows. Only for a proven email: Zoho is matched by address.
  let known: ProfileAnswers = {};
  let target: { module: "Leads" | "Contacts"; id: string } | null = null;
  if (zohoConfigured() && (await emailConfirmed(viewer.id))) {
    const found = await findCrmProfile(viewer.email);
    if (!found.ok) return { error: "We could not check your details just now. Nothing was lost: please send the form again in a minute." };
    if (found.data) {
      known = found.data.answers;
      target = { module: found.data.module, id: found.data.id };
    }
  }

  const merged = { ...known, ...typed };
  for (const key of missingAnswers(merged)) fe[key] ??= key === "license_number" ? "Enter your licence number" : key === "host_agency" ? "Tell us your host agency" : key === "consortium" ? "Choose your consortium" : "Answer this question";

  const logo = String(formData.get("logo_path") ?? "");
  const logoPath = LOGO_PATH.test(logo) && logo.startsWith(`${viewer.id}/`) ? logo : null;

  if (Object.keys(fe).length) {
    // What was typed is kept for the next visit, not only for this page.
    const supabase = await createClient();
    await supabase.rpc("save_verification_draft", { p_answers: typed, p_step: 1, ...(logoPath ? { p_logo_path: logoPath } : {}) });
    return { fieldErrors: fe, error: "Some answers are missing. They are marked below." };
  }

  const { error } = await createServiceClient().rpc("complete_agent_profile", {
    p_user: viewer.id,
    p_answers: typed,
    p_via: "form",
    ...(logoPath ? { p_logo_path: logoPath } : {}),
    ...(target ? { p_zoho_module: target.module, p_zoho_record_id: target.id } : {}),
  });
  if (error) return { error: error.code === "42501" ? "Confirm your email address first: open the link we sent you when you signed up." : "Your profile was not saved. Please try again." };

  after(() => syncProfileToCrm({ ...viewer, profileCompleted: true, profileSynced: false }));
  // The "not complete" banner lives in the app layout: drop every cached copy of it.
  revalidatePath("/", "layout");
  redirect(next);
}

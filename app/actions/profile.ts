"use server";

import { redirect } from "next/navigation";
import { refresh, revalidatePath } from "next/cache";
import { z } from "zod";
import { after } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { AGENCY_MODELS, ANSWER_KEYS, HOST_AGENCY_TYPE, OTHER, PARTNER_TYPES, cleanAnswers, missingForSubmission, normalizeUrl, phoneError } from "@/lib/hub/profile-requirements";
import { listHostAgencies, lookupCrmProfile, pushProfileEdit, syncProfileToCrm } from "@/lib/hub/profile-sync";
import { getViewer, type Viewer } from "@/lib/auth";
import { cleanHostAgency } from "@/lib/hub/intake";
import { getHostAgency } from "@/lib/hub/intake-server";
import { safeNext } from "@/lib/utils";
import type { FormState } from "@/app/actions/auth";

const schema = z.object({
  // Asked apart, like at sign-up: a full name typed as one word left the account without a last name.
  first_name: z.string().trim().min(1, "Enter your first name").max(60),
  last_name: z.string().trim().min(1, "Enter your last name").max(60),
  company: z.string().trim().max(160).optional().transform((v) => v || null),
  is_independent: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
  job_title: z.string().trim().max(120).optional().transform((v) => v || null),
  country: z.string().trim().max(80).optional().transform((v) => v || null),
  phone: z
    .string()
    .trim()
    .max(40)
    .optional()
    .transform((v) => v || null)
    // The same rule as the completion form, so a phone saved here is accepted there.
    .superRefine((v, ctx) => {
      const problem = v ? phoneError(v) : null;
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    }),
  host_agency: z.string().optional().transform((v) => cleanHostAgency("yes", v)),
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
  const { next, host_agency, ...values } = parsed.data;
  if (values.is_independent) values.company = null;
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ ...values, full_name: `${values.first_name} ${values.last_name}`, onboarded_at: viewer.profile.onboarded_at ?? new Date().toISOString() })
    .eq("id", viewer.id);
  if (error) return { error: error.message };
  // Only the form that shows the box may change the host agency.
  let host: Awaited<ReturnType<typeof saveHostAgency>>;
  try {
    if (formData.has("host_agency") && viewer.profile.role === "agent") host = await saveHostAgency(viewer, host_agency);
  } catch (e) {
    console.error("saveHostAgency", e);
    return { error: "Your other details were saved, but not the host agency. Please try again." };
  }
  // Zoho hears about it after the answer is sent: empty fields are filled, and a
  // value Zoho holds differently becomes a note for the team. Never blocks the save.
  after(() => pushProfileEdit(viewer, values, host));
  if (next !== undefined) redirect(safeNext(next));
  refresh();
  return { message: "Profile saved." };
}

/** The verified agency of this name, however it was typed; Zoho slow or down: undefined, and the name stays as typed. */
const listedAgency = async (name: string) => (await listHostAgencies(3000)).find((a) => a.name.toLowerCase() === name.toLowerCase());

/** Keeps the host agency from the profile page. Returns it when it changed, for Zoho. */
async function saveHostAgency(viewer: Viewer, typed: string | null): Promise<{ name: string | null; id?: string } | undefined> {
  const { answers, current } = await getHostAgency(viewer.id);
  if ((typed ?? "") === (current ?? "")) return undefined;
  const listed = typed ? await listedAgency(typed) : undefined;
  const name = listed?.name ?? typed;
  const affiliated = name ? "yes" : "no";
  const supabase = createServiceClient();
  const intake = await supabase.from("hub_advisor_intake").upsert({ user_id: viewer.id, books_through_host: affiliated, host_agency: name }, { onConflict: "user_id" });
  if (intake.error) throw new Error(intake.error.message);
  if (answers) {
    const { error } = await supabase
      .from("agent_verifications")
      .update({ answers: { ...answers, host_affiliated: affiliated, host_agency: name ?? undefined, host_agency_id: listed?.id } })
      .eq("user_id", viewer.id);
    if (error) throw new Error(error.message);
  }
  return { name, id: listed?.id };
}

/* ------------------------------------------------------------------ complete your profile */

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
  // An advisor the team verified still owes these details, so their form is taken.
  if (viewer.profileCompleted && !viewer.profileDetailsOwed) redirect(next);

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
    const problem = typed[key] ? phoneError(typed[key]) : null;
    if (problem) fe[key] = problem;
  }
  if (typed.partner_type && !(PARTNER_TYPES as readonly string[]).includes(typed.partner_type)) delete typed.partner_type;
  if (typed.agency_model && !(AGENCY_MODELS as readonly string[]).includes(typed.agency_model)) delete typed.agency_model;
  for (const key of ["host_affiliated", "consortium_affiliated", "seller_license_required"] as const) {
    if (typed[key] && typed[key] !== "yes" && typed[key] !== "no") delete typed[key];
  }
  // A host agency registering as itself is not affiliated to another one.
  if (typed.partner_type === HOST_AGENCY_TYPE) {
    delete typed.host_affiliated;
    delete typed.host_agency;
  }
  // A follow-up only counts when its question says yes.
  if (typed.host_affiliated === "no") delete typed.host_agency;
  if (typed.consortium_affiliated === "no") delete typed.consortium;
  if (typed.seller_license_required === "no") delete typed.license_number;
  for (const key of ANSWER_KEYS) if (typed[key] && typed[key].length > 255) fe[key] ??= "Keep this under 255 characters";

  // An agency picked from the list is linked to its Zoho account; any other name becomes a new one.
  if (typed.host_agency) {
    // Zoho slow or down: the name is kept as typed and matched when the profile is sent.
    const match = await listedAgency(typed.host_agency);
    if (match) {
      typed.host_agency = match.name;
      typed.host_agency_id = match.id;
    }
  }

  // What Zoho already knows. Only for a proven email: Zoho is matched by address.
  // When Zoho does not answer the form is not refused: only the questions it
  // showed are required, the profile is completed, and the send to Zoho stays
  // owed (the hourly retry and the advisor's next visits take it from there).
  const { known, target, reachable } = await lookupCrmProfile(viewer, 6000);
  const shown = String(formData.get("asked") ?? "").split(",").filter(Boolean);
  const asked = reachable || !shown.length ? null : shown;
  if ((known.partner_type ?? typed.partner_type) === HOST_AGENCY_TYPE) {
    delete typed.host_affiliated;
    delete typed.host_agency;
    delete typed.host_agency_id;
  }

  for (const key of missingForSubmission(typed, known, asked)) fe[key] ??= key === "license_number" ? "Enter your licence number" : key === "host_agency" ? "Tell us your host agency" : key === "consortium" ? "Choose your consortium" : "Answer this question";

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

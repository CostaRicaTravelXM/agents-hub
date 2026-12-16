"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { can, getViewer, isStaff } from "@/lib/auth";
import { fail, type Result } from "@/lib/actions";
import { queueStaffMailboxes } from "@/lib/hub/email-outbox";
import { isUploadKey } from "@/lib/media";
import { objectSize } from "@/lib/storage";
import { afterQuoteChange } from "@/lib/hub/quote-sync";
import { QUOTE_STATUSES, TRIP_PURPOSES, defaultQuoteTitle } from "@/lib/hub/quote-stages";
import type { FormState } from "@/app/actions/auth";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const optionalText = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters`).optional().transform((v) => v || null);
const optionalDate = z.string().trim().optional().transform((v) => v || null).refine((v) => v === null || (ISO_DATE.test(v) && !Number.isNaN(Date.parse(v))), "Choose a date");
const count = (min: number, max: number, message: string) => z.coerce.number({ message }).int(message).min(min, message).max(max, message);

const requestSchema = z
  .object({
    client_key: z.string().uuid(),
    title: optionalText(120),
    destination: z.string().trim().max(120).optional().transform((v) => v || "Costa Rica"),
    start_date: optionalDate,
    end_date: optionalDate,
    flexible_dates: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
    adults: count(1, 200, "Enter how many adults travel"),
    children: z.preprocess((v) => (v === "" || v === undefined ? 0 : v), count(0, 200, "Enter a number, or leave it empty")),
    budget_per_person: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.coerce.number({ message: "Enter an amount in US dollars, digits only" }).min(0).max(1_000_000).nullable()),
    departure_city: optionalText(120),
    purpose: optionalText(80),
    rooms: z.preprocess((v) => (v === "" || v === undefined ? null : v), count(1, 100, "Enter a number of rooms").nullable()),
    interests: optionalText(2000),
    notes: optionalText(4000),
    source_kind: z.enum(["offer", "fam_trip"]).optional(),
    source_slug: z.string().trim().max(160).regex(/^[a-z0-9-]*$/).optional(),
    source_title: optionalText(200),
  })
  .superRefine((v, ctx) => {
    const today = new Date().toISOString().slice(0, 10);
    if (v.start_date && v.start_date < today) ctx.addIssue({ code: "custom", path: ["start_date"], message: "Choose a date from today on" });
    if (v.start_date && v.end_date && v.end_date < v.start_date) ctx.addIssue({ code: "custom", path: ["end_date"], message: "The return date is before the start date" });
    if (v.end_date && !v.start_date) ctx.addIssue({ code: "custom", path: ["start_date"], message: "Add the start date too" });
    if (!v.start_date && !v.notes) ctx.addIssue({ code: "custom", path: ["notes"], message: "With no dates yet, tell us roughly when and what your client is looking for" });
  });

function fieldErrors(e: z.ZodError) {
  const out: Record<string, string> = {};
  for (const i of e.issues) out[String(i.path[0])] ??= i.message;
  return out;
}

/** "Request a quote". Stored first; Zoho and the emails follow once the response is on its way. */
export async function createQuote(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login?next=/quotes/new");
  if (!viewer.profileCompleted && !isStaff(viewer.profile)) redirect("/profile/complete?next=/quotes/new");

  const parsed = requestSchema.safeParse(Object.fromEntries([...formData].filter(([, v]) => typeof v === "string")));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error), error: "Some details are missing. They are marked below." };
  const { client_key, ...v } = parsed.data;
  if (v.purpose && !(TRIP_PURPOSES as readonly string[]).includes(v.purpose)) v.purpose = null;
  const title = v.title && v.title.length >= 3 ? v.title : defaultQuoteTitle({ destination: v.destination, start_date: v.start_date, end_date: v.end_date, adults: v.adults, children: v.children });

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_hub_quote", { p: { ...v, title }, p_client_key: client_key });
  if (error || !data) {
    if (error?.code === "42501") redirect("/profile/complete?next=/quotes/new");
    return { error: "Your request was not sent. Nothing was lost: please try again." };
  }
  after(async () => {
    await queueStaffMailboxes(data, "New quote request", `${viewer.profile.full_name || viewer.email} asked for a quote: ${data.title}.`);
    await afterQuoteChange(data.id);
  });
  revalidatePath("/quotes");
  redirect(`/quotes/${data.id}?sent=1`);
}

const idSchema = z.coerce.number().int().positive();

function refreshQuote(id: number) {
  revalidatePath(`/quotes/${id}`);
  revalidatePath(`/admin/quotes/${id}`);
  revalidatePath("/quotes");
  revalidatePath("/admin/quotes");
}

/** A message in the thread, from the advisor or from the team. */
export async function postQuoteMessage(quoteId: number, body: string): Promise<Result> {
  try {
    const viewer = await getViewer();
    if (!viewer) return { ok: false, error: "Sign in again to send your message." };
    const id = idSchema.parse(quoteId);
    const text = z.string().trim().min(1, "Write a message first").max(4000, "Keep the message under 4,000 characters").parse(body);
    const supabase = await createClient();
    const { data: message, error } = await supabase.rpc("hub_quote_post_message", { p_quote: id, p_body: text });
    if (error) throw error;
    after(async () => {
      if (!message.from_staff) {
        const { data: q } = await supabase.from("hub_quote_requests").select("id, title, zoho_deal_number").eq("id", id).maybeSingle();
        if (q) await queueStaffMailboxes(q, "New message on a quote", text);
      }
      await afterQuoteChange(id);
    });
    refreshQuote(id);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

const ACTION_TITLE = { accept: "Quote accepted", request_changes: "Changes requested", cancel: "Request cancelled" } as const;

/** The advisor's buttons: accept the quote, ask for changes, cancel the request. */
export async function advisorQuoteAction(quoteId: number, action: keyof typeof ACTION_TITLE, message?: string): Promise<Result> {
  try {
    const viewer = await getViewer();
    if (!viewer) return { ok: false, error: "Sign in again to continue." };
    const id = idSchema.parse(quoteId);
    if (!(action in ACTION_TITLE)) return { ok: false, error: "Unknown action" };
    const text = z.string().trim().max(4000).optional().parse(message);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("hub_quote_advisor_action", { p_quote: id, p_action: action, ...(text ? { p_message: text } : {}) });
    if (error) throw error;
    after(async () => {
      await queueStaffMailboxes(data, ACTION_TITLE[action], text || data.title);
      await afterQuoteChange(id);
    });
    refreshQuote(id);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

async function staff() {
  const viewer = await getViewer();
  if (!viewer || !isStaff(viewer.profile) || !can(viewer, "quotes", "update")) throw new Error("Your role does not allow this.");
  return createClient();
}

export async function setQuoteStatus(quoteId: number, status: string): Promise<Result> {
  try {
    const supabase = await staff();
    const id = idSchema.parse(quoteId);
    const next = z.enum(QUOTE_STATUSES).parse(status);
    const { error } = await supabase.rpc("hub_quote_staff_set_status", { p_quote: id, p_status: next });
    if (error) throw error;
    after(() => afterQuoteChange(id));
    refreshQuote(id);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

const proposalSchema = z
  .object({
    url: z
      .string()
      .trim()
      .max(1000)
      .optional()
      .transform((v) => v || null)
      .refine((v) => v === null || /^https:\/\/\S+\.\S+/.test(v), "Paste the full link, starting with https://"),
    file: z
      .object({ key: z.string().max(400), name: z.string().trim().min(1).max(260) })
      .nullable()
      .optional()
      .transform((v) => v ?? null)
      .refine((v) => v === null || isUploadKey("quote", v.key), "Upload the PDF again"),
    total_price: z.preprocess((v) => (v === "" || v === undefined || v === null ? null : v), z.coerce.number({ message: "Enter the total in US dollars, digits only" }).min(0).max(100_000_000).nullable()),
    valid_until: z.string().trim().optional().transform((v) => v || null).refine((v) => v === null || ISO_DATE.test(v), "Choose a date"),
    note: z.string().trim().max(2000, "Keep the note under 2,000 characters").optional().transform((v) => v || null),
  })
  .refine((v) => v.url !== null || v.file !== null, { message: "Add the link to the quote, or upload the PDF", path: ["url"] });

export type ProposalInput = { url?: string; file?: { key: string; name: string } | null; total_price?: string; valid_until?: string; note?: string };

/** Sends the quote, as a link (Travefy) or an uploaded PDF, and moves the request to Quote ready. */
export async function sendQuoteProposal(quoteId: number, input: ProposalInput): Promise<Result> {
  try {
    const supabase = await staff();
    const id = idSchema.parse(quoteId);
    const v = proposalSchema.parse(input);
    // The file must really be in storage: its size is read there, not taken from the browser.
    const size = v.file ? await objectSize("private", v.file.key) : null;
    if (v.file && size === null) return { ok: false, error: "The PDF did not finish uploading. Upload it again." };
    const { error } = await supabase.rpc("hub_quote_send_proposal", {
      p_quote: id,
      ...(v.url ? { p_url: v.url } : {}),
      ...(v.file ? { p_file_path: v.file.key, p_file_name: v.file.name, p_file_size: size! } : {}),
      ...(v.total_price !== null ? { p_total_price: v.total_price } : {}),
      ...(v.valid_until ? { p_valid_until: v.valid_until } : {}),
      ...(v.note ? { p_note: v.note } : {}),
    });
    if (error) throw error;
    after(() => afterQuoteChange(id));
    refreshQuote(id);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** "Try again" for a request Zoho CRM does not have yet. */
export async function retryQuoteCrm(quoteId: number): Promise<Result> {
  try {
    const supabase = await staff();
    const id = idSchema.parse(quoteId);
    const { error } = await supabase.rpc("hub_quote_retry_crm", { p_quote: id });
    if (error) throw error;
    after(() => afterQuoteChange(id));
    refreshQuote(id);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

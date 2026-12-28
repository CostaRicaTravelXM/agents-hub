"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { fail, permClient, uuid, type Result } from "@/lib/actions";
import { mailConfigured } from "@/lib/mail";
import { SECTIONS } from "@/lib/reports/build";
import { cadenceOf, sendReportManually } from "@/lib/reports/run";
import { FREQUENCIES, choosePeriod } from "@/lib/reports/schedule";

const email = z.string().trim().toLowerCase().max(254).email("One of the addresses is not a valid email.");

const reportSchema = z.object({
  name: z.string().trim().min(2, "Give the report a name.").max(80),
  frequency: z.enum(FREQUENCIES),
  weekday: z.coerce.number().int().min(0).max(6),
  category_id: uuid.nullable(),
  sections: z.array(z.enum(SECTIONS)).min(1, "Choose at least one section for the report."),
  recipients: z
    .array(email)
    .transform((list) => [...new Set(list)])
    .refine((list) => list.length >= 1, "Add at least one email address.")
    .refine((list) => list.length <= 20, "A report can go to 20 addresses at most."),
  note: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .transform((v) => v || null),
  enabled: z.boolean(),
  everything_next: z.boolean(),
});

export type ReportInput = z.input<typeof reportSchema>;

export async function saveReport(id: string | null, input: ReportInput): Promise<Result<{ id: string }>> {
  try {
    const { supabase, viewer } = await permClient("reports", id ? "update" : "create");
    const v = reportSchema.parse(input);
    if (id) {
      const { error } = await supabase.from("hub_report_schedules").update(v).eq("id", uuid.parse(id));
      if (error) throw error;
      refresh();
      return { ok: true, data: { id } };
    }
    const { data, error } = await supabase
      .from("hub_report_schedules")
      .insert({ ...v, created_by: viewer.id })
      .select("id")
      .single();
    if (error) throw error;
    refresh();
    return { ok: true, data: { id: data.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteReport(id: string): Promise<Result> {
  try {
    const { supabase } = await permClient("reports", "delete");
    const { error } = await supabase.from("hub_report_schedules").delete().eq("id", uuid.parse(id));
    if (error) throw error;
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setReportEnabled(id: string, enabled: boolean): Promise<Result> {
  try {
    const { supabase } = await permClient("reports", "update");
    const { error } = await supabase.from("hub_report_schedules").update({ enabled }).eq("id", uuid.parse(id));
    if (error) throw error;
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

const dayString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const periodChoice = z.union([z.enum(["current", "last", "all"]), z.object({ from: dayString, to: dayString })]);

/**
 * Sends the saved report right away: to the admin alone (`test`), or to everyone on its list.
 * It does not move the schedule: the next automatic send still goes out on its day.
 */
export async function sendReport(id: string, choice: z.input<typeof periodChoice>, test: boolean): Promise<Result<{ to: string[] }>> {
  try {
    // A test goes only to the person asking, so viewing is enough; the real send needs edit.
    const { supabase, viewer } = await permClient("reports", test ? "read" : "update");
    if (!mailConfigured()) return { ok: false, error: "Email is not set up on this server yet, so nothing was sent." };
    const { data: schedule, error } = await supabase.from("hub_report_schedules").select("*").eq("id", uuid.parse(id)).single();
    if (error) throw error;
    const period = choosePeriod(cadenceOf(schedule), periodChoice.parse(choice), new Date());
    const to = test ? [viewer.email] : schedule.recipients;
    const sent = await sendReportManually(schedule, period, { test, to, sentBy: viewer.id });
    refresh();
    if (!sent.ok) return { ok: false, error: `The email could not be sent: ${sent.error}` };
    return { ok: true, data: { to } };
  } catch (e) {
    return fail(e);
  }
}

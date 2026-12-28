"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/auth";
import { fail, permClient, type Result } from "@/lib/actions";
import { env } from "@/lib/env";
import { flushOutbox } from "@/lib/hub/email-outbox";
import type { Tables } from "@/lib/database.types";

export type BellItem = Pick<Tables<"hub_notifications">, "id" | "kind" | "title" | "body" | "href" | "read_at" | "created_at" | "updates">;
export type BellState = { items: BellItem[]; unread: number; total: number };

/** The notifications of the signed-in person, newest first: the first ones for the bell, or one page of the full list. */
export async function loadNotifications(limit = 15, page = 1): Promise<BellState> {
  const viewer = await getViewer();
  if (!viewer) return { items: [], unread: 0, total: 0 };
  const supabase = await createClient();
  const size = Math.max(1, Math.min(Math.trunc(limit) || 15, 100));
  const from = (Math.max(1, Math.min(Math.trunc(page) || 1, 100_000)) - 1) * size;
  const [{ data, count: total, error }, { count }] = await Promise.all([
    supabase
      .from("hub_notifications")
      .select("id, kind, title, body, href, read_at, created_at, updates", { count: "exact" })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + size - 1),
    supabase.from("hub_notifications").select("id", { count: "exact", head: true }).is("read_at", null).throwOnError(),
  ]);
  // PGRST103: a page past the last one, which is only empty.
  if (error && error.code !== "PGRST103") throw error;
  return { items: data ?? [], unread: count ?? 0, total: total ?? 0 };
}

/** Marks the listed notifications read, or all of them. */
export async function markNotificationsRead(ids?: number[]): Promise<Result> {
  try {
    const viewer = await getViewer();
    if (!viewer) return { ok: false, error: "Sign in again." };
    const list = ids ? z.array(z.number().int().positive()).max(200).parse(ids) : undefined;
    const supabase = await createClient();
    const { error } = await supabase.rpc("mark_hub_notifications_read", list ? { p_ids: list } : {});
    if (error) throw error;
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** "Email me Hub announcements" on the Profile page. */
export async function setAnnouncementEmails(on: boolean): Promise<Result> {
  try {
    const viewer = await getViewer();
    if (!viewer) return { ok: false, error: "Sign in again." };
    const supabase = await createClient();
    const { error } = await supabase.rpc("set_hub_announcement_emails", { p_on: Boolean(on) });
    if (error) throw error;
    revalidatePath("/profile");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

const broadcastSchema = z
  .object({
    title: z.string().trim().min(3, "Write a title").max(120, "Keep the title under 120 characters"),
    body: z.string().trim().min(1, "Write the message").max(2000, "Keep the message under 2,000 characters"),
    href: z
      .string()
      .trim()
      .max(500)
      .optional()
      .transform((v) => v || null)
      .refine((v) => v === null || /^\/[^/]/.test(v) || /^https:\/\//.test(v), "Use a Hub page like /offers, or a full link starting with https://"),
    audience: z.enum(["all", "groups"]),
    group_ids: z.array(z.string().uuid()).max(100),
    send_email: z.boolean(),
  })
  .refine((v) => v.audience === "all" || v.group_ids.length > 0, { message: "Choose at least one group", path: ["group_ids"] });

export type BroadcastInput = z.input<typeof broadcastSchema>;

/** How many advisors a send would reach, for the confirm step. */
export async function countBroadcastRecipients(audience: "all" | "groups", groupIds: string[]): Promise<Result<number>> {
  try {
    const { supabase } = await permClient("notifications", "read");
    const ids = z.array(z.string().uuid()).max(100).parse(groupIds);
    const { data, error } = await supabase.rpc("count_hub_broadcast_recipients", { p_audience: audience === "groups" ? "groups" : "all", p_group_ids: ids });
    if (error) throw error;
    return { ok: true, data: data ?? 0 };
  } catch (e) {
    return fail(e);
  }
}

/** Sends one notification to every advisor, or to the advisors of the chosen groups. */
export async function sendBroadcast(input: BroadcastInput): Promise<Result<{ recipients: number; emails: number }>> {
  try {
    const { supabase } = await permClient("notifications", "create");
    const v = broadcastSchema.parse(input);
    const { data, error } = await supabase.rpc("send_hub_broadcast", {
      p_title: v.title,
      p_body: v.body,
      p_href: v.href ?? "",
      p_audience: v.audience,
      p_group_ids: v.audience === "groups" ? v.group_ids : [],
      p_send_email: v.send_email,
    });
    if (error) throw error;
    // The first batch leaves now; /api/cron/outbox sends the rest and retries failures.
    if (v.send_email) after(() => flushOutbox({ kind: "announcement", limit: env.announcementBatch }));
    revalidatePath("/admin/notifications");
    return { ok: true, data: { recipients: data.recipient_count, emails: data.email_count } };
  } catch (e) {
    return fail(e);
  }
}

/** "Try again" for the emails of the last 7 days that were given up after five tries. */
export async function retryFailedEmails(): Promise<Result<number>> {
  try {
    const { supabase } = await permClient("notifications", "create");
    const { data, error } = await supabase.rpc("hub_email_retry_failed");
    if (error) throw error;
    after(() => flushOutbox());
    revalidatePath("/admin/notifications");
    return { ok: true, data };
  } catch (e) {
    return fail(e);
  }
}

/**
 * The unsubscribe link of an announcement email. Works without signing in: the
 * token in the link is the proof. Only announcement emails stop.
 */
export async function unsubscribeAnnouncements(_prev: { done: boolean } | undefined, formData: FormData): Promise<{ done: boolean }> {
  const token = z.string().uuid().safeParse(formData.get("t"));
  if (!token.success) return { done: false };
  const { createServiceClient } = await import("@/lib/supabase/server");
  const { data } = await createServiceClient()
    .from("hub_notification_prefs")
    .update({ announcement_emails: false, updated_at: new Date().toISOString() })
    .eq("unsubscribe_token", token.data)
    .select("user_id");
  return { done: Boolean(data?.length) };
}

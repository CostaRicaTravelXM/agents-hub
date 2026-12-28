import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import type { Json } from "@/lib/database.types";
import { flushOutbox } from "@/lib/hub/email-outbox";
import { DIGEST_DAYS_AHEAD, buildDeskDigest, deskEmailPayload, digestDue, digestSubject, readDigestSettings, type DeskCounts, type DeskDigest, type DeskRow, type DigestDue } from "@/lib/hub/quote-desk";

type Service = ReturnType<typeof createServiceClient>;

/** Every request the team has to look at now, for the morning email and "My day". `supabase` must be the service client. */
export async function readDeskLines(supabase: Service): Promise<DeskRow[]> {
  const { data, error } = await supabase.rpc("hub_quote_desk_lines", { p_days: DIGEST_DAYS_AHEAD });
  if (error) throw new Error(`The quotes summary could not be read: ${error.message}`);
  return data ?? [];
}

/** What the morning email would list right now. */
export async function readDeskDigest(supabase: Service, now: Date = new Date()): Promise<DeskDigest> {
  return buildDeskDigest(await readDeskLines(supabase), now);
}

export type DigestRun = { day: string; outcome: "sent" | "empty" | "skipped"; reason: DigestDue["reason"] | "no_mailbox" | "taken"; recipients: number; total: number; counts?: DeskCounts; emails: number };

/**
 * The job behind /api/cron/quote-digest. Safe to call as often as you like:
 * the day is claimed in hub_quote_digest_runs (one row per Costa Rica day), so
 * only one run ever queues the email, and each queued row carries a key unique
 * to the day and the mailbox. A day with nothing to report is recorded as
 * "empty" and sends nothing.
 */
export async function runDailyDigest(now: Date = new Date()): Promise<DigestRun> {
  const supabase = createServiceClient();
  const [{ data: settingsRow }, { data: last }] = await Promise.all([
    supabase.from("hub_quote_desk_settings").select("digest_enabled, digest_hour").maybeSingle(),
    supabase.from("hub_quote_digest_runs").select("day").order("day", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const due = digestDue(now, readDigestSettings(settingsRow), last?.day ?? null);
  const skipped = (reason: DigestRun["reason"]): DigestRun => ({ day: due.day, outcome: "skipped", reason, recipients: 0, total: 0, emails: 0 });
  if (!due.send) return skipped(due.reason);
  const to = env.quoteStaffEmails;
  // Nobody to send to: the day stays open, so the email leaves once a mailbox is set.
  if (!to.length) return skipped("no_mailbox");

  const digest = await readDeskDigest(supabase, now);
  const outcome = digest.total ? "sent" : "empty";
  const { error: claimError } = await supabase.from("hub_quote_digest_runs").insert({ day: due.day, outcome, recipients: digest.total ? to.length : 0, total: digest.total, counts: digest.counts as unknown as Json });
  // Another run took today in the same moment.
  if (claimError?.code === "23505") return skipped("taken");
  if (claimError) throw new Error(`Today's summary could not be recorded: ${claimError.message}`);
  if (!digest.total) return { day: due.day, outcome, reason: "due", recipients: 0, total: 0, counts: digest.counts, emails: 0 };

  const rows = to.map((email) => ({ to_email: email, kind: "system", subject: digestSubject(digest).slice(0, 200), payload: deskEmailPayload(digest) as unknown as Json, dedupe_key: `quote-digest:${due.day}:${email}` }));
  const { error } = await supabase.from("hub_email_outbox").upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true });
  if (error) {
    // Not queued: give the day back so the next run tries again. The keys keep a repeat from doubling.
    await supabase.from("hub_quote_digest_runs").delete().eq("day", due.day);
    throw new Error(`Today's summary could not be queued: ${error.message}`);
  }
  const mail = await flushOutbox({ kind: "system" });
  return { day: due.day, outcome, reason: "due", recipients: to.length, total: digest.total, counts: digest.counts, emails: mail.sent };
}

/** "Send it now to me": today's lists to one address, marked as a test. Never counts as the day's email. */
export async function sendDigestTest(toEmail: string, userId: string, now: Date = new Date()): Promise<{ total: number; sent: boolean }> {
  const supabase = createServiceClient();
  const digest = await readDeskDigest(supabase, now);
  const { error } = await supabase.from("hub_email_outbox").insert({ user_id: userId, to_email: toEmail, kind: "system", subject: `Test · ${digestSubject(digest)}`.slice(0, 200), payload: deskEmailPayload(digest, { test: true }) as unknown as Json });
  if (error) throw new Error(`The test email could not be queued: ${error.message}`);
  const mail = await flushOutbox({ kind: "system" });
  return { total: digest.total, sent: mail.configured && mail.sent > 0 };
}

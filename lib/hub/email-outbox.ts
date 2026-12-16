import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import { mailConfigured, sendMail } from "@/lib/mail";
import { readPayload, renderNotificationHtml, renderNotificationText } from "@/lib/hub/email-templates";

const MAX_TRIES = 5;

export type FlushResult = { configured: boolean; sent: number; failed: number };

/**
 * Sends emails waiting in hub_email_outbox, one message per person: nobody
 * sees another advisor's address. Never throws. A failure stays in the queue
 * and is tried again (5 times) by /api/cron/outbox.
 *
 * `kind: "quote"` is used right after a change to a quote, so the person hears
 * about it within seconds; announcements go out in batches from the cron.
 */
export async function flushOutbox(opts: { kind?: "quote" | "announcement" | "system"; limit?: number } = {}): Promise<FlushResult> {
  const out: FlushResult = { configured: mailConfigured(), sent: 0, failed: 0 };
  if (!out.configured) return out;
  try {
    const supabase = createServiceClient();
    const { data: rows, error } = await supabase.rpc("claim_hub_email_outbox", { p_limit: opts.limit ?? 25, ...(opts.kind ? { p_kind: opts.kind } : {}) });
    if (error || !rows?.length) return out;
    const appUrl = env.appUrl.replace(/\/+$/, "");
    for (const row of rows) {
      try {
        let unsubscribeUrl: string | null = null;
        if (row.kind === "announcement" && row.user_id) {
          const { data: token } = await supabase.rpc("hub_unsubscribe_token", { p_user: row.user_id });
          if (token) unsubscribeUrl = `${appUrl}/unsubscribe?t=${token}`;
        }
        const payload = readPayload(row.payload);
        const options = { appUrl, kind: row.kind as "quote" | "announcement" | "system", unsubscribeUrl };
        await sendMail({ to: [row.to_email], subject: row.subject, html: renderNotificationHtml(payload, options), text: renderNotificationText(payload, options) });
        await supabase.from("hub_email_outbox").update({ status: "sent", sent_at: new Date().toISOString(), last_error: null, claimed_at: null }).eq("id", row.id);
        out.sent++;
      } catch (e) {
        const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
        await supabase
          .from("hub_email_outbox")
          .update({ status: row.attempts >= MAX_TRIES ? "failed" : "pending", last_error: message, claimed_at: null })
          .eq("id", row.id);
        out.failed++;
      }
    }
  } catch (e) {
    console.error("flushOutbox", e instanceof Error ? e.message : e);
  }
  return out;
}

/**
 * The shared mailboxes in QUOTE_STAFF_EMAILS hear about what advisors do on a
 * quote. Team accounts are told by the database itself (hub_quote_notify_staff).
 */
export async function queueStaffMailboxes(quote: { id: number; title: string; zoho_deal_number: string | null }, title: string, body: string): Promise<void> {
  const to = env.quoteStaffEmails;
  if (!to.length) return;
  try {
    const supabase = createServiceClient();
    const ref = quote.zoho_deal_number ?? `Request #${quote.id}`;
    // A team account with the same address already has this email.
    const { data: known } = await supabase.from("profiles").select("email").in("email", to).neq("role", "agent");
    const skip = new Set((known ?? []).map((p) => p.email.toLowerCase()));
    const rows = to
      .filter((email) => !skip.has(email))
      .map((email) => ({
        to_email: email,
        kind: "quote",
        subject: `${title} · ${ref}`.slice(0, 200),
        payload: { heading: title, body: body.slice(0, 600), href: `/admin/quotes/${quote.id}`, cta: "Open in Admin", quote: quote.title, ref },
      }));
    if (rows.length) await supabase.from("hub_email_outbox").insert(rows);
  } catch (e) {
    console.error("queueStaffMailboxes", e instanceof Error ? e.message : e);
  }
}

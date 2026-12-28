import type { Metadata } from "next";
import { can, requirePermission } from "@/lib/auth";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import { mailConfigured } from "@/lib/mail";
import { AdminHeader, Panel } from "@/components/admin/ui";
import { Tour } from "@/components/shell/tour";
import { DigestSettingsForm, DigestTestButton, HoldMinutesForm } from "@/components/quotes/staff-desk";
import { countsText, hourLabel, longDay, nextDigestLabel, readDigestSettings, type DeskCounts } from "@/lib/hub/quote-desk";

export const metadata: Metadata = { title: "Quote settings" };

const timeInCostaRica = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Costa_Rica" });

export default async function DailyQuotesEmailPage() {
  const viewer = await requirePermission("quotes");
  const canEdit = can(viewer, "quotes", "update");
  const supabase = await createClient();
  const [{ data: row }, { data: runs }] = await Promise.all([
    supabase.from("hub_quote_desk_settings").select("digest_enabled, digest_hour, hold_minutes").maybeSingle(),
    supabase.from("hub_quote_digest_runs").select("day, outcome, recipients, total, counts, created_at").order("day", { ascending: false }).limit(10),
  ]);
  const settings = readDigestSettings(row);
  const mailboxes = env.quoteStaffEmails;
  const mail = mailConfigured();
  const last = runs?.[0] ?? null;
  const lastSent = runs?.find((r) => r.outcome === "sent") ?? null;
  // How the last email did in the queue: sent, still waiting, or failed. The queue is server only.
  const { data: queued } = lastSent ? await createServiceClient().from("hub_email_outbox").select("status").like("dedupe_key", `quote-digest:${lastSent.day}:%`) : { data: null };
  const failed = (queued ?? []).filter((q) => q.status === "failed").length;
  const waiting = (queued ?? []).filter((q) => q.status === "pending").length;
  const next = nextDigestLabel(new Date(), settings, last?.day ?? null);

  return (
    <>
      <div className="lg:pr-16">
        <AdminHeader
          back={{ href: "/admin/quotes", label: "Quotes" }}
          title="Quote settings"
          description="How long the team can undo what it sends, and the email of each working morning."
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:items-start">
        <div className="min-w-0 space-y-6">
          <Panel tour="settings-undo" title="Undo" description="What the team sends to an advisor waits this long. Until then it can be undone, and the advisor sees nothing.">
            <HoldMinutesForm key={row?.hold_minutes ?? 5} minutes={row?.hold_minutes ?? 5} canEdit={canEdit} />
          </Panel>

          <Panel tour="settings-email" title="The daily email" description="Everything on quotes that needs someone today. The bell and the emails about each request stay as they are.">
            <DigestSettingsForm key={`${settings.enabled}-${settings.hour}`} enabled={settings.enabled} hour={settings.hour} canEdit={canEdit} />
            <p data-testid="digest-next" data-tour="settings-next" className="mt-5 border-t border-line pt-4 text-[15px] text-body">
              {!settings.enabled
                ? "The daily email is switched off."
                : !mailboxes.length
                  ? "It cannot be sent yet: no mailbox is set."
                  : next
                    ? `Next email: ${next}, Costa Rica time. Never on Saturday or Sunday, and not on a day with nothing to report.`
                    : null}
            </p>
          </Panel>

          <Panel title="Who receives it" description="The shared quote mailboxes, the same ones that get the email about each new request.">
            {mailboxes.length ? (
              <ul data-testid="digest-mailboxes" className="space-y-1 text-[16px] break-all text-ink">
                {mailboxes.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            ) : (
              <p role="alert" className="rounded-md bg-sunken p-4 text-[15px] font-semibold text-ink">
                No mailbox is set, so the email goes to nobody. Ask the person who looks after the Hub’s server to add it.
              </p>
            )}
            <p className="mt-3 text-[15px] text-muted">A mailbox does not need a Hub account. The links in the email open Admin and ask the reader to sign in. To change the list, ask the person who looks after the site.</p>
            {!mail ? <p className="mt-3 text-[15px] font-semibold text-ink">Email is not set up on this site, so nothing is sent.</p> : null}
          </Panel>
        </div>

        <div className="min-w-0 space-y-6">
          <Panel title="The last email">
            {lastSent ? (
              <div data-testid="digest-last">
                <p className="text-[16px] text-ink">
                  <strong className="font-semibold">{longDay(lastSent.day)}</strong> at {timeInCostaRica(lastSent.created_at)}, to {lastSent.recipients} mailbox{lastSent.recipients === 1 ? "" : "es"}.
                </p>
                <p className="mt-1 text-[16px] text-body">It listed {countsText(lastSent.counts as Partial<DeskCounts>) || "nothing"}.</p>
                {failed ? <p className="mt-2 text-[15px] font-semibold text-danger">{failed === 1 ? "One copy" : `${failed} copies`} could not be delivered after five tries.</p> : waiting ? <p className="mt-2 text-[15px] text-muted">Still on its way out. It is tried again within ten minutes.</p> : null}
              </div>
            ) : (
              <p data-testid="digest-last" className="text-[15px] text-muted">
                No daily email has been sent yet. The first one leaves on the next working day from {hourLabel(settings.hour)}.
              </p>
            )}
            {last && last.outcome === "empty" && (!lastSent || last.day > lastSent.day) ? (
              <p className="mt-3 text-[15px] text-body">{longDay(last.day)}: nothing to report, so no email was sent.</p>
            ) : null}
            {(runs?.length ?? 0) > 1 ? (
              <ul className="mt-5 space-y-1 border-t border-line pt-4 text-[15px] text-body" aria-label="Earlier days">
                {runs!.slice(1).map((r) => (
                  <li key={r.day}>
                    <span className="text-ink">{longDay(r.day)}</span>: {r.outcome === "sent" ? countsText(r.counts as Partial<DeskCounts>) || "sent" : "nothing to report, no email"}
                  </li>
                ))}
              </ul>
            ) : null}
          </Panel>

          <Panel title="Try it" description="Sends today’s lists to your own address, marked as a test. The mailboxes get nothing, and it does not count as today’s email.">
            {canEdit ? <DigestTestButton email={viewer.email} /> : <p className="text-[15px] text-muted">Your role can see this page but not send a test.</p>}
            <p className="mt-3 text-[15px] text-muted">It goes to {viewer.email}.</p>
          </Panel>

          <Panel title="What it lists">
            <ol className="list-decimal space-y-1.5 pl-5 text-[15px] text-body">
              <li>Requests waiting for our first answer, longest wait first.</li>
              <li>Requests where the advisor replied or asked for changes.</li>
              <li>Quotes that expire in the next 3 days, or expired and were not renewed.</li>
              <li>Deposits and balances due in the next 3 days, or overdue.</li>
              <li>Requests closed as “Not now” whose follow-up date has come.</li>
            </ol>
            <p className="mt-3 text-[15px] text-muted">Each line opens the request, names the advisor and the owner. Requests nobody owns come first. A list shows 25 lines, then a link to the rest.</p>
          </Panel>
        </div>
      </div>
      <Tour name="admin.quote-settings" />
    </>
  );
}

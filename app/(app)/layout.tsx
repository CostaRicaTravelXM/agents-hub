import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireViewer } from "@/lib/auth";
import { ensureCrmLead } from "@/lib/hub/crm";
import { ensureAgentProfile } from "@/lib/hub/profile-sync";
import { alertClientNow, firstRunPending, getIntake } from "@/lib/hub/intake-server";
import { flushOutbox } from "@/lib/hub/email-outbox";
import { AppShell } from "@/components/shell/app-shell";
import { REQUESTED_PATH_HEADER, safeNext } from "@/lib/utils";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer();
  // The first-run sequence (/welcome): the name and host agency for accounts that skipped
  // the sign-up form, then two short questions for accounts created through the Hub's sign-up.
  if (await firstRunPending(viewer)) {
    // proxy.ts passes the page that was asked for, so the advisor lands there after /welcome.
    const wanted = safeNext((await headers()).get(REQUESTED_PATH_HEADER), "");
    redirect(wanted ? `/welcome?next=${encodeURIComponent(wanted)}` : "/welcome");
  }
  // Already read above for this request, so this costs nothing more.
  const intake = viewer.profile.role === "agent" ? await getIntake(viewer.id) : null;
  const alertOwed = Boolean(intake?.has_client_now && !intake.client_alert_at);
  // First confirmed sign-in with a complete profile: the lead goes to Zoho CRM
  // once, after this response has been sent, so nobody waits on n8n.
  // Then the advisor profile: completed straight from Zoho when it already has
  // every answer, or sent to Zoho when it was completed in the form.
  after(async () => {
    await ensureCrmLead(viewer);
    await ensureAgentProfile(viewer);
    // "I have a client now" whose alert to the quotes desk could not be queued when it was answered.
    if (alertOwed && (await alertClientNow(viewer)) === "queued") await flushOutbox({ kind: "quote" });
  });
  return <AppShell viewer={viewer}>{children}</AppShell>;
}

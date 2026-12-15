import { redirect } from "next/navigation";
import { after } from "next/server";
import { needsWelcome, requireViewer } from "@/lib/auth";
import { ensureCrmLead } from "@/lib/hub/crm";
import { ensureAgentProfile } from "@/lib/hub/profile-sync";
import { AppShell } from "@/components/shell/app-shell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer();
  if (needsWelcome(viewer.profile)) redirect("/welcome");
  // First confirmed sign-in with a complete profile: the lead goes to Zoho CRM
  // once, after this response has been sent, so nobody waits on n8n.
  // Then the advisor profile: completed straight from Zoho when it already has
  // every answer, or sent to Zoho when it was completed in the form.
  after(async () => {
    await ensureCrmLead(viewer);
    await ensureAgentProfile(viewer);
  });
  return <AppShell viewer={viewer}>{children}</AppShell>;
}

import type { Metadata } from "next";
import { LogOut, Users } from "lucide-react";
import Link from "next/link";
import { isStaff, requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";
import { ActionForm } from "@/components/action-form";
import { Page, PageHeader } from "@/components/shell/app-shell";
import { ReplayTours } from "@/components/shell/replay-tours";
import { Tour } from "@/components/shell/tour";
import { Avatar } from "@/components/shell/user-menu";
import { JoinGroupForm, ProfileForm } from "@/components/profile-forms";
import { AnnouncementSwitch } from "@/components/announcement-switch";
import { SendMyResetLink } from "@/components/auth-forms";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/surface";
import { FirstQuestionsForm } from "@/components/first-questions-form";
import { offersQuestionsCard } from "@/lib/hub/intake";
import { getHostAgency, getIntake } from "@/lib/hub/intake-server";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Profile" };

function Section({ title, description, children, tour }: { title: string; description?: string; children: React.ReactNode; tour?: string }) {
  return (
    <section data-tour={tour} className="grid gap-5 border-t border-line py-8 md:grid-cols-[260px_minmax(0,1fr)] md:gap-10 md:py-10">
      <div>
        <h2 className="font-ui text-[18px] font-semibold text-ink">{title}</h2>
        {description ? <p className="mt-1.5 text-[15px] text-muted">{description}</p> : null}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export default async function ProfilePage() {
  const viewer = await requireViewer();
  const supabase = await createClient();
  const [{ data: groups }, { data: prefs }] = await Promise.all([
    supabase.rpc("my_groups").throwOnError(),
    supabase.from("hub_notification_prefs").select("announcement_emails").eq("user_id", viewer.id).maybeSingle().throwOnError(),
  ]);
  const p = viewer.profile;
  // Asked of advisors only, and not of a host agency registering as itself.
  const host = p.role === "agent" ? await getHostAgency(viewer.id) : null;
  // Advisors who joined before the two sign-up questions existed may answer them here, or close the card.
  const askQuestions = offersQuestionsCard(p.role, p.role === "agent" ? await getIntake(viewer.id) : null);

  return (
    <Page className="max-w-[1040px]">
      <PageHeader title="Your profile" lead="Your name appears on your certificates exactly as it is here. If you correct it, they show the new one." />

      <div className="mb-8 flex items-center gap-4 rounded-lg bg-sunken p-5 md:gap-5 md:p-6">
        <Avatar name={p.full_name} url={p.avatar_url} size={64} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-ui text-[20px] font-semibold text-ink">{p.full_name ?? viewer.email}</p>
          <p className="text-[15px] text-muted">
            {[p.is_independent ? "Independent agent" : p.company, p.country].filter(Boolean).join(", ")}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge tone={p.role === "agent" ? "neutral" : "inverse"} className={p.role === "agent" ? "bg-white" : undefined}>{viewer.roleName}</Badge>
            {isStaff(p) ? null : viewer.profileCompleted ? (
              <Badge tone="neutral" className="bg-white">Profile completed</Badge>
            ) : null}
            <Badge tone="neutral" className="bg-white">Joined {formatDate(p.created_at, { month: "short", year: "numeric" })}</Badge>
          </div>
        </div>
      </div>

      <Section tour="profile-details" title="Your details" description="Your name goes on your certificates. The TravelXM team sees all of these details.">
        <ProfileForm profile={p} hostAgency={host && !host.isHost ? (host.current ?? "") : undefined} />
      </Section>

      {askQuestions ? (
        <Section title="Two quick questions" description="Optional. Your answers help the TravelXM team send you what is useful.">
          <div data-questions-card className="rounded-lg bg-sunken p-5 md:p-6">
            <FirstQuestionsForm next="/profile" optional />
          </div>
        </Section>
      ) : null}

      {isStaff(p) || viewer.profileCompleted ? null : (
        <Section title="Complete your profile" description="How you work, your host agency and your licence. TravelXM needs it to set up your commissions.">
          <Button asChild size="lg">
            <Link href="/profile/complete?next=/profile">Complete my profile</Link>
          </Button>
        </Section>
      )}

      <Section title="Groups" description="Partner programs and cohorts give you access to extra courses. Enter the invite code TravelXM sent you.">
        {groups?.length ? (
          <ul className="mb-6 space-y-2">
            {groups.map((g) => (
              <li key={g.id} className="flex items-center gap-3 rounded-lg bg-sunken p-4">
                <span className="grid size-10 place-items-center rounded-pill bg-toucan text-black">
                  <Users aria-hidden className="size-5 stroke-[1.75]" />
                </span>
                <div className="min-w-0">
                  <p className="font-ui text-[15px] font-semibold text-ink">{g.name}</p>
                  <p className="text-[15px] text-muted">
                    {g.description ? `${g.description}. ` : ""}Joined {formatDate(g.joined_at)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mb-5 text-[15px] text-muted">You are not in any group yet.</p>
        )}
        <JoinGroupForm />
      </Section>

      <Section tour="profile-emails" title="Emails" description="What TravelXM sends to your inbox.">
        <AnnouncementSwitch initial={prefs?.announcement_emails ?? true} />
      </Section>

      <Section tour="profile-password" title="Set or change your password" description="No password yet, because you came in from one of our emails? Set one here. We send a secure link to your email; open it and choose your password.">
        <div className="max-w-md">
          <SendMyResetLink email={viewer.email} />
        </div>
      </Section>

      {isStaff(p) || viewer.profileCompleted ? (
        <Section tour="profile-tours" title="Short tours" description={isStaff(p) ? "The few steps that show how each part of Admin works." : "The few steps that show how each part of the Hub works."}>
          <ReplayTours home={isStaff(p) ? "/admin" : "/dashboard"} />
        </Section>
      ) : null}

      <Section title="Sign out" description="Sign out of the TravelXM Agents Hub on this device.">
        <ActionForm action={signOut}>
          <Button type="submit" variant="secondary">
            <LogOut aria-hidden /> Sign out
          </Button>
        </ActionForm>
      </Section>
      <Tour name="hub.profile" />
    </Page>
  );
}

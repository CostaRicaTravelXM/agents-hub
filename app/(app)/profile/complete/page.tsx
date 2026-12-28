import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck } from "lucide-react";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Page, PageHeader } from "@/components/shell/app-shell";
import { Button } from "@/components/ui/button";
import { ProfileCompleteForm } from "@/components/profile-complete-form";
import { cleanAnswers, questionsToAsk, type ProfileAnswers } from "@/lib/hub/profile-requirements";
import { listHostAgencies, lookupCrmProfile } from "@/lib/hub/profile-sync";
import { hostDraftFromIntake } from "@/lib/hub/intake";
import { getIntake } from "@/lib/hub/intake-server";
import { formatDate, safeNext } from "@/lib/utils";

export const metadata: Metadata = { title: "Complete your profile" };

export default async function CompleteProfilePage({ searchParams }: PageProps<"/profile/complete">) {
  const viewer = await requireViewer("/profile/complete");
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? safeNext(sp.next, "") : "";
  const supabase = await createClient();
  const { data: row } = await supabase.from("agent_verifications").select("status, answers, reviewed_at, completed_via").eq("user_id", viewer.id).maybeSingle().throwOnError();

  // Verified by the team with what it knew: the form stays open, so the advisor can add the rest.
  if (row?.status === "approved" && row.completed_via !== "staff") {
    return (
      <Page className="max-w-[760px]">
        <PageHeader title="Your profile is complete" lead="Thank you. TravelXM has what it needs to work with you." />
        <div className="flex items-start gap-4 rounded-lg bg-sunken p-5 md:p-6">
          <CircleCheck aria-hidden className="mt-0.5 size-6 shrink-0 stroke-[1.75] text-success" />
          <div>
            <p className="font-ui text-[17px] font-semibold text-ink">Completed{row.reviewed_at ? ` on ${formatDate(row.reviewed_at)}` : ""}</p>
            <p className="mt-1 text-[15px] text-muted">
              Something changed, like your host agency or your licence? Write to{" "}
              <a className="xm-link" href="mailto:sales@travelxm.com">
                sales@travelxm.com
              </a>{" "}
              and we will update it.
            </p>
          </div>
        </div>
        <Button asChild size="lg" className="mt-8">
          <Link href={next || "/dashboard"}>{next ? "Continue" : "Back to Home"}</Link>
        </Button>
      </Page>
    );
  }

  // What Zoho CRM already holds for this advisor, read only for a proven email.
  // The form never shows those values: it just leaves their questions out.
  // Zoho gets a short time to answer. When it is slow or down the page does not
  // wait: it asks every question and suggests no agencies.
  const [{ known }, hostAgencies, intake] = await Promise.all([lookupCrmProfile(viewer, 2500), listHostAgencies(2500), getIntake(viewer.id)]);
  const p = viewer.profile;
  const draft: ProfileAnswers = {
    // The Hub profile fills in what it has; a saved draft wins over it.
    ...cleanAnswers({ company: p.is_independent ? "" : (p.company ?? ""), job_title: p.job_title ?? "", phone: p.phone ?? "" }),
    // The host agency answer given at sign-up, so it is not asked twice. Still editable here.
    ...hostDraftFromIntake(intake),
    ...cleanAnswers(row?.answers as Record<string, unknown> | null),
  };
  const ask = questionsToAsk(known);
  const knownCount = Object.keys(known).length;

  return (
    <Page className="max-w-[760px]">
      <PageHeader
        title="Complete your profile"
        lead={
          knownCount
            ? "We already have most of your details. These are the only ones missing."
            : "Tell us how you work, so we can set up your commissions and send you the right offers. It takes about three minutes."
        }
      />
      <ProfileCompleteForm ask={ask} draft={draft} hostAgencies={hostAgencies.map((a) => a.name)} next={next} userId={viewer.id} hostUnsure={intake?.books_through_host === "not_sure" && !draft.host_affiliated} />
    </Page>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { needsWelcome, requireViewer } from "@/lib/auth";
import { NameForm } from "@/components/auth-forms";
import { FirstQuestionsForm } from "@/components/first-questions-form";
import { BrandLink, Cutout } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { ensureCrmLead } from "@/lib/hub/crm";
import { needsFirstQuestions } from "@/lib/hub/intake";
import { getIntake } from "@/lib/hub/intake-server";
import { safeNext } from "@/lib/utils";

export const metadata: Metadata = { title: "Welcome" };

/**
 * The one sequence a new advisor meets after signing in for the first time:
 *
 *   1. Name and host agency: only when sign-up did not ask (Google, a sign-in link).
 *   2. Two short questions: every account created through the Hub's sign-up.
 *   3. "You have a client": only after answering yes, with the way to a quote.
 *
 * Each step is asked again on the next visit until it is answered, and then
 * never again. With nothing left to ask this page sends the advisor on to
 * `next`, the page they wanted, so it cannot hold anyone or loop.
 */
export default async function WelcomePage({ searchParams }: PageProps<"/welcome">) {
  const viewer = await requireViewer("/welcome");
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : undefined);
  const intake = viewer.profile.role === "agent" ? await getIntake(viewer.id) : null;
  const nameStep = needsWelcome(viewer.profile);
  const questionsStep = needsFirstQuestions(viewer.profile.role, intake);
  const clientStep = !nameStep && !questionsStep && sp.step === "client" && intake?.has_client_now === true;
  if (!nameStep && !questionsStep && !clientStep) redirect(next);

  // The sign-up reaches Zoho even if the advisor stops at the questions: the app layout, which usually sends it, is not rendered yet.
  if (!nameStep) after(() => ensureCrmLead(viewer));

  const hasName = Boolean(viewer.profile.first_name && viewer.profile.last_name);
  const steps = nameStep && questionsStep ? 2 : 0;

  return (
    <div className="relative min-h-dvh overflow-hidden">
      <header className="xm-container flex h-24 items-center">
        <BrandLink />
      </header>
      <main className="xm-container max-w-[560px] pt-6 pb-20">
        {nameStep ? (
          <>
            {steps ? <p className="mb-3 font-ui text-[15px] font-semibold text-muted">Step 1 of {steps}</p> : null}
            <h1 className="xm-title">{hasName ? "Tell us about you" : "What\u2019s your name?"}</h1>
            <p className="xm-lead mt-4 text-muted">
              {hasName
                ? "One last thing: tell us how you book, so we set you up the right way."
                : "We only need this to create your TravelXM account. It\u2019s also the name on your certificates, so type it the way you want it to appear."}
            </p>
            <div className="mt-10 rounded-lg bg-card p-6 shadow-card md:p-8">
              <NameForm
                firstName={viewer.profile.first_name}
                lastName={viewer.profile.last_name}
                company={viewer.profile.company}
                isIndependent={viewer.profile.is_independent}
                host={{ answer: intake?.books_through_host, hostAgency: intake?.host_agency }}
                more={questionsStep}
                next={next}
              />
            </div>
          </>
        ) : questionsStep ? (
          <>
            <h1 className="xm-title">Welcome{viewer.profile.first_name ? `, ${viewer.profile.first_name}` : ""}</h1>
            <p className="xm-lead mt-4 text-muted">Two quick questions, so we show you what helps most. Then you are in.</p>
            <div className="mt-10 rounded-lg bg-card p-6 shadow-card md:p-8">
              <FirstQuestionsForm next={next} />
            </div>
          </>
        ) : (
          <>
            <h1 className="xm-title">Let&rsquo;s get your client a quote</h1>
            <p className="xm-lead mt-4 text-muted">
              Tell us about the trip and our team in Costa Rica answers with a quote you can send to your client.
              {viewer.profileCompleted ? "" : " First we ask a few details about your business. It takes about three minutes, once."}
            </p>
            <div className="mt-10 flex flex-col gap-3 rounded-lg bg-card p-6 shadow-card md:p-8">
              <Button asChild size="lg" block>
                <Link href="/quotes/new">Request a quote</Link>
              </Button>
              <Button asChild size="lg" variant="secondary" block>
                <Link href={next}>Later</Link>
              </Button>
              <p className="text-[15px] text-muted">
                {intake?.client_alert_at ? "We have told our quotes team you have a client, so they are ready when you write. " : ""}You will always find &ldquo;Quotes&rdquo; in the menu.
              </p>
            </div>
          </>
        )}
      </main>
      <Cutout name="macaw" width={96} height={396} className="top-10 -right-4 hidden lg:block" />
    </div>
  );
}

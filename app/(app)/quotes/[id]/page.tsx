import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { ChevronLeft, CircleCheck } from "lucide-react";
import { requireQuotesAccess } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getQuoteThread } from "@/lib/hub/quotes";
import { refreshQuoteFromCrm } from "@/lib/hub/quote-sync";
import { isQuoteStatus } from "@/lib/hub/quote-stages";
import { Page } from "@/components/shell/app-shell";
import { Tour } from "@/components/shell/tour";
import { AdvisorQuoteView } from "@/components/quotes/advisor-quote-view";
import { getQuoteExtras } from "@/lib/hub/quote-extras";
import { getCancellationPolicy } from "@/lib/hub/cancellation-policy-faq";
import { listColleagues } from "@/lib/hub/quote-colleague-email";

export const metadata: Metadata = { title: "Quote request" };

export default async function QuotePage({ params, searchParams }: PageProps<"/quotes/[id]">) {
  const { id: raw } = await params;
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const viewer = await requireQuotesAccess(`/quotes/${id}`);
  const thread = await getQuoteThread(id);
  // The team reads requests in Admin; this page is the advisor's own.
  if (!thread || thread.quote.agent_id !== viewer.id || !isQuoteStatus(thread.quote.status)) notFound();
  const { quote, proposals } = thread;
  const [colleagues, policy, extras] = await Promise.all([listColleagues(id), getCancellationPolicy(), getQuoteExtras(await createClient(), id, proposals.map((p) => p.id))]);
  const sp = await searchParams;
  const sent = sp.sent === "1";
  // Arriving from the email link, after the 6-digit code: "confirmed" when the step they were on was done, "retry" when it was not.
  const confirmed = sp.confirmed === "1";
  const retry = sp.retry === "1";

  if (quote.agent_unread) {
    const supabase = await createClient();
    await supabase.rpc("hub_quote_mark_read", { p_quote: id });
  }
  // A stage the team changed in Zoho shows on the next visit, and in the bell.
  after(() => refreshQuoteFromCrm(id));

  return (
    <Page className="max-w-[1120px]">
      <Link href="/quotes" className="mb-4 inline-flex min-h-11 items-center gap-1 font-ui text-[16px] font-semibold text-link hover:text-link-hover">
        <ChevronLeft aria-hidden className="size-5 stroke-[2]" /> Quotes
      </Link>

      {sent ? (
        <p role="status" className="mb-6 flex items-start gap-3 rounded-md bg-sunken p-4 text-[16px] text-ink">
          <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-success" />
          <span>Your request is with our team. We answer here and email you each time there is news.</span>
        </p>
      ) : null}

      {confirmed ? (
        <p role="status" className="mb-6 flex items-start gap-3 rounded-md bg-sunken p-4 text-[16px] text-ink">
          <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-success" />
          <span>Thank you, that was you. You are signed in, and what you sent is with our team.{viewer.profileCompleted ? "" : " To sign in next time without an email, set a password under Profile."}</span>
        </p>
      ) : null}
      {retry ? (
        <p role="alert" className="mb-6 rounded-md border border-danger bg-card p-4 text-[16px] text-danger">
          You are signed in, but your last step was not saved. Nothing was lost: what you typed is in the message box below. Please send it again.
        </p>
      ) : null}

      <AdvisorQuoteView {...thread} {...extras} colleagues={colleagues} policy={policy} advisorName={viewer.profile.full_name || "You"} restoreDraft={retry} />
      {!retry ? <Tour name="hub.quote" /> : null}
    </Page>
  );
}

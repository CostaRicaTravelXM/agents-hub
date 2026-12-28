import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Eye } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AdvisorQuoteView } from "@/components/quotes/advisor-quote-view";
import { getCancellationPolicy } from "@/lib/hub/cancellation-policy-faq";
import type { QuoteAfter } from "@/lib/hub/quote-after";
import { listColleagues } from "@/lib/hub/quote-colleague-email";
import { getQuoteExtras } from "@/lib/hub/quote-extras";
import { withHeldFiles } from "@/lib/hub/quote-held";
import { listHeld } from "@/lib/hub/quote-hold";
import type { QuoteOption } from "@/lib/hub/quote-options";
import { isQuoteStatus } from "@/lib/hub/quote-stages";
import { getQuoteThread, type Quote, type QuoteMessage, type QuoteProposal } from "@/lib/hub/quotes";

export const metadata: Metadata = { title: "As the advisor sees it" };

type Preview = { problem?: string | null; quote?: Quote; messages?: QuoteMessage[]; proposals?: QuoteProposal[]; options?: QuoteOption[]; after?: QuoteAfter | null };

/**
 * The advisor's page of a request, for the team to look at: with what has not
 * been sent yet as if it had (`?planned=1` adds what is planned for later).
 * Nothing can be done from here, and nothing is marked as read.
 */
export default async function AsAdvisorPage({ params, searchParams }: PageProps<"/admin/quotes/[id]/as-advisor">) {
  await requirePermission("quotes");
  const id = Number((await params).id);
  const thread = await getQuoteThread(id);
  if (!thread || !isQuoteStatus(thread.quote.status)) notFound();
  const supabase = await createClient();
  const planned = (await searchParams).planned === "1";
  const [all, colleagues, policy, extras] = await Promise.all([listHeld(supabase, id), listColleagues(id), getCancellationPolicy(), getQuoteExtras(supabase, id, thread.proposals.map((p) => p.id))]);
  const held = all.filter((h) => planned || !h.scheduled);
  const { data, error } = held.length ? await supabase.rpc("hub_quote_preview", { p_quote: id, p_scheduled: planned }) : { data: null, error: null };
  const preview = (data ?? {}) as Preview;
  const { quote, messages, proposals, options, after } = preview.quote
    ? { quote: { ...preview.quote, advisor: thread.quote.advisor }, messages: preview.messages ?? [], after: preview.after ?? null, ...withHeldFiles(preview.proposals ?? [], preview.options ?? [], thread.proposals.map((p) => p.id), held) }
    : { ...thread, ...extras };

  return (
    <>
      <div className="mb-8 rounded-lg bg-ink p-4 text-white md:px-5">
        <p role="note" className="flex items-start gap-3 text-[16px]">
          <Eye aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75]" />
          <span className="min-w-0">
            <strong className="font-semibold">This is the advisor’s page.</strong> {held.length && preview.quote ? "It includes what has not been sent yet." : "Nothing can be changed from here."}
            {preview.problem ? <span className="block">What waits to be sent cannot be shown: {preview.problem}</span> : null}
            {error ? <span role="alert" className="block">What waits to be sent could not be loaded, so this is the page without it. Reload the page to try again.</span> : null}
          </span>
        </p>
        <div className="mt-2 flex flex-wrap gap-x-6">
          <Link href={`/admin/quotes/${id}`} className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-white underline underline-offset-4">
            <ChevronLeft aria-hidden className="size-5 stroke-[1.75]" /> Back to the request
          </Link>
          {all.some((h) => h.scheduled) ? (
            <Link href={`/admin/quotes/${id}/as-advisor${planned ? "" : "?planned=1"}`} className="inline-flex min-h-11 items-center text-[15px] font-semibold text-white underline underline-offset-4">
              {planned ? "Without what is planned for later" : "With what is planned for later"}
            </Link>
          ) : null}
        </div>
      </div>
      <AdvisorQuoteView quote={quote} messages={messages.map((m) => ({ ...m, sender: m.from_staff ? null : m.sender }))} proposals={proposals} options={options} after={after} colleagues={colleagues} policy={policy} advisorName={thread.quote.advisor?.full_name || "You"} readOnly />
    </>
  );
}

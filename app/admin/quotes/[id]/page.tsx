import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { ExternalLink, TriangleAlert } from "lucide-react";
import { can, requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import { getQuoteThread } from "@/lib/hub/quotes";
import { refreshQuoteFromCrm } from "@/lib/hub/quote-sync";
import { isQuoteStatus } from "@/lib/hub/quote-stages";
import { zohoConfigured } from "@/lib/zoho/client";
import { AdminHeader, Panel } from "@/components/admin/ui";
import { ViewOnly } from "@/components/admin/permissions";
import { ProposalCard, QuoteDetails, StageBadge } from "@/components/quotes/quote-bits";
import { ProposalForm, RetryCrm, StageControl } from "@/components/quotes/staff-panel";
import { QuoteThread } from "@/components/quotes/thread";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Quote request" };

export default async function AdminQuotePage({ params }: PageProps<"/admin/quotes/[id]">) {
  const viewer = await requirePermission("quotes");
  const { id: raw } = await params;
  const id = Number(raw);
  const thread = await getQuoteThread(id);
  if (!thread || !isQuoteStatus(thread.quote.status)) notFound();
  const { quote, messages, proposals } = thread;
  const status = quote.status;
  const canAnswer = can(viewer, "quotes", "update");
  const advisorName = quote.advisor?.full_name || quote.advisor?.email || "the advisor";
  const zoho = zohoConfigured();

  if (quote.staff_unread && canAnswer) {
    const supabase = await createClient();
    await supabase.rpc("hub_quote_mark_read", { p_quote: id });
  }
  after(() => refreshQuoteFromCrm(id));

  return (
    <>
      <div className="lg:pr-16">
        <AdminHeader
          back={{ href: "/admin/quotes", label: "Quotes" }}
          title={quote.title}
          description={
            <>
              {quote.zoho_deal_number ?? `Request #${quote.id}`} · from {advisorName}
              {quote.advisor?.company ? `, ${quote.advisor.company}` : ""} · sent {formatDate(quote.created_at)}
              {/* Under the title on every width, so it reads with the request and not as a button. */}
              <span className="mt-3 block">
                <StageBadge status={status} />
              </span>
            </>
          }
        />
      </div>

      <ViewOnly>
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
          <div className="min-w-0 space-y-6">
            <Panel title="Conversation" description="Your reply goes to the advisor in the Hub and by email, and is kept as a note on the Booking.">
              <QuoteThread quoteId={id} messages={messages} side="staff" advisorName={advisorName} canWrite={canAnswer} />
            </Panel>
            <Panel title="The request">
              <QuoteDetails quote={quote} />
              {quote.advisor?.email ? (
                <p className="mt-5 border-t border-line pt-4 text-[15px] text-muted">
                  Advisor’s email:{" "}
                  <a href={`mailto:${quote.advisor.email}`} className="xm-link">
                    {quote.advisor.email}
                  </a>
                </p>
              ) : null}
            </Panel>
          </div>

          <div className="min-w-0 space-y-6">
            <Panel title="Stage" description="Changing it here changes the Booking in Zoho. A change made in Zoho shows here within minutes.">
              <StageControl quoteId={id} status={status} />
            </Panel>

            <Panel title={proposals.length ? "Send a new version of the quote" : "Send the quote"} description="Moves the request to Quote ready. The advisor can then accept it or ask for changes.">
              <ProposalForm quoteId={id} hasProposal={proposals.length > 0} />
            </Panel>

            {proposals.length ? <ProposalCard proposals={proposals} voice="staff" /> : null}

            <Panel title="Zoho CRM">
              {!zoho ? (
                <p className="text-[15px] text-muted">Zoho CRM is not connected on this site, so no Booking is created.</p>
              ) : quote.zoho_deal_id ? (
                <>
                  <p className="text-[15px] text-ink">
                    Booking <strong className="font-semibold">{quote.zoho_deal_number ?? "created"}</strong>
                    {quote.zoho_deal_name ? <span className="block text-muted">{quote.zoho_deal_name}</span> : null}
                  </p>
                  <a href={`${env.zohoCrmWebUrl}/tab/Potentials/${quote.zoho_deal_id}`} target="_blank" rel="noopener noreferrer" className="xm-link mt-3 inline-flex min-h-11 items-center gap-1.5 font-semibold">
                    Open in Zoho CRM <ExternalLink aria-hidden className="size-4 stroke-[2]" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                  {quote.stage_push_pending ? <p className="mt-2 text-[15px] text-muted">The latest stage is on its way to Zoho.</p> : null}
                </>
              ) : (
                <p className="text-[15px] text-muted">{quote.crm_sync_error ? "This request is not in Zoho yet." : "The Booking is being created."}</p>
              )}
              {zoho && quote.crm_sync_error ? (
                <div role="alert" className="mt-4 rounded-md bg-sunken p-4">
                  <p className="flex items-start gap-2 text-[15px] text-ink">
                    <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-danger" />
                    <span className="break-words">{quote.crm_sync_error}</span>
                  </p>
                  {canAnswer ? (
                    <div className="mt-3">
                      <RetryCrm quoteId={id} />
                    </div>
                  ) : null}
                </div>
              ) : null}
              {quote.crm_notice ? <p className="mt-4 rounded-md bg-sunken p-4 text-[15px] break-words text-ink">{quote.crm_notice}</p> : null}
            </Panel>
          </div>
        </div>
      </ViewOnly>
    </>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { ClipboardList, Cloud, CreditCard, ExternalLink, LockKeyhole, Mail, Paperclip, Pencil, TriangleAlert, Users } from "lucide-react";
import { can, requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import { zohoConfigured } from "@/lib/zoho/client";
import { afterSteps, hasAfterStage, type QuoteAfter } from "@/lib/hub/quote-after";
import { closeSummary, followUpDue, staffCloseKinds } from "@/lib/hub/quote-closing";
import { listColleagues } from "@/lib/hub/quote-colleague-email";
import { isQuoteExpired, todayAnywhere } from "@/lib/hub/quote-dates";
import { getQuoteDesk, listSavedReplies } from "@/lib/hub/quote-desk-queries";
import { getQuoteExtras } from "@/lib/hub/quote-extras";
import { costaRicaWhen, heldArgs, heldQuote, openFailures } from "@/lib/hub/quote-held";
import { listRecentHeld, releaseDueQuotes } from "@/lib/hub/quote-hold";
import { getLinkStatus, type LinkStatus } from "@/lib/hub/quote-link";
import { optionsView } from "@/lib/hub/quote-options";
import { isOpen, isQuoteStatus, type QuoteStatus } from "@/lib/hub/quote-stages";
import { MAX_SYNC_TRIES, refreshQuoteFromCrm } from "@/lib/hub/quote-sync";
import { TIMELINE, quoteTimeline, waitingFor, type TimelineStatus } from "@/lib/hub/quote-timeline";
import { getQuoteThread, quoteRef, type Quote } from "@/lib/hub/quotes";
import { hubToday } from "@/lib/hub/today";
import { formatDate } from "@/lib/utils";
import { Panel } from "@/components/admin/ui";
import { ViewOnly } from "@/components/admin/permissions";
import { AfterSteps } from "@/components/quotes/after-steps";
import { QuoteColleagues } from "@/components/quotes/colleagues";
import { QuoteFiles } from "@/components/quotes/email-parts";
import { TripMobile } from "@/components/quotes/trip-mobile";
import { LinkControls } from "@/components/quotes/link-panel";
import { ProposalCard, QuoteDetails, proposalHref } from "@/components/quotes/quote-bits";
import { QuoteOptions } from "@/components/quotes/quote-options";
import { SideRow } from "@/components/quotes/side-row";
import { OwnerPicker, StaffNotes } from "@/components/quotes/staff-desk";
import { RetryCrm } from "@/components/quotes/staff-life";
import { AskButton, StaffWorkspace } from "@/components/quotes/staff-workspace";
import { QuoteThread } from "@/components/quotes/thread";
import { Badge } from "@/components/ui/surface";
import { Tour } from "@/components/shell/tour";
import { Help } from "@/components/ui/help";

export const metadata: Metadata = { title: "Quote request" };

/** Where the request stands and what comes next, in one line under the stages. */
const NOTES: Partial<Record<QuoteStatus, string>> = {
  request: "New request. The advisor waits for a quote.",
  quoted: "The advisor can accept the quote or ask for changes.",
  renegotiating: "The advisor asked for changes.",
  accepted: "Quote accepted. The deposit comes next.",
  deposit_paid: "Deposit received. The booking comes next.",
  booked: "Booked. Mark it as completed after the trip.",
  completed: "This trip is completed.",
};

export default async function AdminQuotePage({ params, searchParams }: PageProps<"/admin/quotes/[id]">) {
  const viewer = await requirePermission("quotes");
  const [{ id: raw }, { step }] = await Promise.all([params, searchParams]);
  const id = Number(raw);
  const thread = await getQuoteThread(id);
  if (!thread || !isQuoteStatus(thread.quote.status)) notFound();
  const { quote, messages, proposals } = thread;
  const supabase = await createClient();
  const canAnswer = can(viewer, "quotes", "update");
  const [colleagues, desk, extras, recent, access, enteredBy, replies, { data: closed }, { data: teamFiles }] = await Promise.all([
    listColleagues(id),
    // Team only: who owns the request, and the private notes. Never read on the advisor's pages.
    getQuoteDesk(id, viewer.id),
    getQuoteExtras(supabase, id, proposals.map((p) => p.id)),
    listRecentHeld(supabase, id),
    // A request the team created from an email: who entered it, and how the advisor's email and its link are doing.
    quote.staff_created ? getLinkStatus(id) : null,
    quote.staff_created && quote.created_by ? supabase.from("profiles").select("full_name").eq("id", quote.created_by).maybeSingle().then((r) => r.data?.full_name) : null,
    canAnswer ? listSavedReplies() : [],
    // Team only too: why it was closed, the note about it and the day to follow up.
    supabase.from("hub_quote_closing").select("close_reason, close_note, follow_up_on").eq("quote_id", id).maybeSingle(),
    // Files that came with an email only the team sees; the others show under their message.
    supabase.from("hub_quote_files").select("id, name, size").eq("quote_id", id).is("message_id", null).order("id"),
  ]);

  // Reads this person's own bell entries for the request. It does not answer it:
  // "waiting for us" ends with a reply, a quote or a stage change.
  if (quote.staff_unread && canAnswer) await supabase.rpc("hub_quote_mark_read", { p_quote: id });
  after(async () => {
    await releaseDueQuotes();
    await refreshQuoteFromCrm(id);
  });

  // What the team did and the advisor has not been told yet is shown on top of what is recorded.
  const held = recent.filter((h) => h.state === "held");
  const now = held.filter((h) => !h.scheduled);
  const last = (kind: string) => now.findLast((h) => h.kind === kind);
  const status = now.at(-1)?.next_status ?? quote.status;
  const pending = status !== quote.status;
  const closing = last("close");
  const stored = { ...quote, close_reason: null, close_note: null, follow_up_on: null, ...closed };
  const shut = closing && pending ? { status, close_kind: heldArgs(closing).kind ?? null, close_reason: heldArgs(closing).reason ?? null, close_note: heldArgs(closing).note ?? null, follow_up_on: heldArgs(closing).follow_up ?? null } : stored;
  const closedAs = pending && !closing ? null : closeSummary(shut);
  const quotes = held.filter((h) => h.kind === "proposal" || h.kind === "options");
  const newQuote = quotes.findLast((h) => !h.scheduled);
  const newDate = last("valid_until");
  const validUntil = newDate && (!newQuote || newDate.id > newQuote.id) ? (heldArgs(newDate).valid_until ?? null) : newQuote ? (heldArgs(newQuote).valid_until ?? null) : (proposals[0]?.valid_until ?? null);
  const hasProposal = proposals.length > 0 || Boolean(newQuote);
  const expired = status === "quoted" && isQuoteExpired(validUntil);
  const details = { ...extras.after, ...(last("after") ? heldArgs(last("after")!).details : {}) } as QuoteAfter;
  const payments = Object.keys(details).length ? details : null;

  const today = hubToday();
  const advisorName = quote.advisor?.full_name || quote.advisor?.email || "the advisor";
  const view = optionsView(proposals, extras.options, quote.accepted_option_id);
  // A request being moved back to Request starts over: its earlier quoting is not where it stands.
  const quotingSince = status === "request" && pending ? null : (desk.quoting?.since ?? null);
  const quoting = status === "request" && quotingSince ? desk.quoting : null;
  const steps = quoteTimeline({ status, quotingSince, closedFrom: closing ? quote.status : quote.closed_from_status, createdAt: quote.created_at, statusChangedAt: quote.status_changed_at, events: messages.filter((m) => m.kind === "event") });
  const sentAt = [quote.status_changed_at, proposals[0]?.created_at, messages.findLast((m) => m.from_staff && m.kind !== "event")?.created_at].filter((d) => d !== undefined).sort().at(-1) ?? null;
  const waiting = now.length ? null : waitingFor({ status, quoting: Boolean(quoting), staffUnread: quote.staff_unread, waitingSince: quote.waiting_since, sentAt });
  const followUp = !pending && followUpDue(stored, today);
  const paid = afterSteps(payments, today);
  const late = paid.some((s) => s.state === "overdue");

  return (
    <StaffWorkspace
      quoteId={id}
      userId={viewer.id}
      canAnswer={canAnswer}
      title={quote.title}
      description={
        <>
          {quoteRef(quote)} · from {advisorName}
          {quote.advisor?.company ? `, ${quote.advisor.company}` : ""} · {quote.staff_created ? "received by email" : "sent"} {formatDate(quote.created_at)}
          {waiting || followUp ? (
            <span className="mt-3 flex flex-wrap gap-2">
              {waiting ? <Badge data-waiting={waiting.who} data-tone={waiting.tone} tone={waiting.tone}>{waiting.text}</Badge> : null}
              {followUp ? <Badge tone="warning">Follow up today</Badge> : null}
            </span>
          ) : null}
        </>
      }
      status={status}
      start={step === "close" || TIMELINE.some((t) => t.status === step) ? (step as TimelineStatus | "close") : undefined}
      pending={pending}
      steps={steps}
      held={held}
      failures={openFailures(recent)}
      hasProposal={hasProposal}
      expired={expired}
      validUntil={validUntil}
      versions={proposals.slice(1).flatMap((p) => (proposalHref(p) ? [{ version: p.version, href: proposalHref(p)! }] : []))}
      after={payments}
      quoting={quoting}
      closeKinds={staffCloseKinds(status)}
      minDate={todayAnywhere()}
      today={today}
      note={
        status === "lost" || status === "cancelled" ? (
          <p data-closed-as>
            <strong className="font-semibold">{closedAs ?? "Closed"}</strong>
            {quote.closed_at && !pending ? <span className="text-muted"> · closed {formatDate(quote.closed_at)}</span> : null}
            {shut.close_note ? <span className="mt-1 block break-words whitespace-pre-line text-body">{shut.close_note}</span> : null}
          </p>
        ) : status === "quoted" && !hasProposal ? (
          <Warn>
            <strong className="font-semibold">Zoho says Quoted, but no quote was sent from the Hub.</strong> The advisor cannot accept anything yet.
          </Warn>
        ) : expired ? (
          <Warn>This quote has expired. The advisor cannot accept it until it has a new date.</Warn>
        ) : (
          <p>{pending ? "The advisor does not see this yet." : quoting ? "We are working on the quote. Only the team sees this stage." : NOTES[status]}</p>
        )
      }
    >
      <ViewOnly>{null}</ViewOnly>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
        <div className="min-w-0 space-y-6">
          {quotes.map((h, n) => {
            const q = heldQuote(h, (proposals[0]?.version ?? 0) + n + 1);
            const sharedHref = proposalHref(q.proposal);
            return (
              <ProposalCard
                key={h.id}
                proposals={[q.proposal]}
                voice="staff"
                pending={h.scheduled ? `Planned for ${costaRicaWhen(h.release_at)}` : "Not sent yet"}
                optionsArea={q.options.length ? <QuoteOptions quoteId={id} proposalId={q.proposal.id} options={q.options} shared={sharedHref ? { href: sharedHref, isFile: Boolean(q.proposal.file_path) } : null} acceptedId={null} voice="staff" /> : undefined}
              />
            );
          })}
          {proposals.length ? (
            <ProposalCard
              proposals={newDate && !newQuote ? [{ ...proposals[0], valid_until: validUntil }, ...proposals.slice(1)] : proposals}
              voice="staff"
              expired={!newQuote && expired}
              acceptedId={quote.accepted_proposal_id}
              acceptedLabel={view.acceptedLabel}
              optionsArea={view.latest.length ? <QuoteOptions quoteId={id} proposalId={proposals[0].id} options={view.latest} shared={view.shared} acceptedId={quote.accepted_option_id} voice="staff" /> : undefined}
            />
          ) : null}
          <Panel title="Conversation" actions={<Help about="the conversation">Your reply goes to the advisor in the Hub and by email, with the people in copy. It is also kept as a note on the Booking in Zoho.</Help>}>
            <QuoteThread quoteId={id} messages={messages} side="staff" advisorName={advisorName} canWrite={canAnswer} staff={{ userId: viewer.id, held, replies, names: { firstName: quote.advisor?.first_name || quote.advisor?.full_name?.split(" ")[0] || null, tripName: quote.title } }} />
          </Panel>
        </div>

        <aside data-tour="quote-side" aria-label="About this request" className="min-w-0 divide-y divide-line rounded-lg bg-card shadow-card [&>details:last-child:not([open])>summary]:rounded-b-lg">
          <OwnerPicker quoteId={id} ownerId={desk.owner?.id ?? null} ownerName={desk.owner?.name ?? null} me={viewer.id} team={desk.team} canEdit={canAnswer} />
          {hasAfterStage(status) ? (
            <SideRow name="payments" icon={<CreditCard aria-hidden />} label="Payments" value={late ? "Overdue" : paid.length || "Nothing yet"} alert={late}>
              <AfterSteps after={payments} today={today} voice="staff" />
              {canAnswer ? (
                <div className="mt-4">
                  <AskButton what="after">
                    <Pencil aria-hidden /> Edit payments and booking
                  </AskButton>
                </div>
              ) : null}
            </SideRow>
          ) : null}
          <SideRow name="notes" icon={<LockKeyhole aria-hidden />} label="Private notes" value={desk.notes.length || "None"}>
            <StaffNotes quoteId={id} notes={desk.notes} canEdit={canAnswer} canDeleteAny={viewer.profile.role === "admin"} />
          </SideRow>
          {teamFiles?.length ? (
            <SideRow name="files" icon={<Paperclip aria-hidden />} label="Private files" value={teamFiles.length}>
              <p className="mb-3 text-[15px] text-muted">They came by email. Only the team sees them.</p>
              <QuoteFiles files={teamFiles} />
            </SideRow>
          ) : null}
          <SideRow name="copy" icon={<Users aria-hidden />} label="People in copy" value={colleagues.length || "Nobody"}>
            <QuoteColleagues quoteId={id} people={colleagues} side="staff" canEdit={canAnswer} open={isOpen(status)} />
          </SideRow>
          <SideRow name="trip" icon={<ClipboardList aria-hidden />} label="Trip details" value={quote.destination}>
            <div className="[&_dl]:grid-cols-1 [&_dl>div]:block">
              <QuoteDetails quote={quote} />
            </div>
            <div className="mt-5 border-t border-line pt-5">
              <TripMobile quoteId={id} mobile={quote.trip_mobile} canEdit={canAnswer} />
            </div>
            {quote.advisor?.email ? (
              <p className="mt-5 border-t border-line pt-4 text-[15px] break-words text-muted">
                Advisor’s email:{" "}
                <a href={`mailto:${quote.advisor.email}`} className="xm-link">
                  {quote.advisor.email}
                </a>
              </p>
            ) : null}
          </SideRow>
          {access ? (
            <SideRow
              name="link"
              icon={<Mail aria-hidden />}
              label="Advisor’s email"
              value={access.email?.status === "failed" ? "Not sent" : access.link?.state === "ok" ? (access.link.uses ? "Opened" : "Not opened") : access.link ? "Link off" : "On its way"}
              alert={access.email?.status === "failed"}
            >
              <EmailLink access={access} enteredBy={enteredBy ?? null} createdAt={quote.created_at} waiting={now.length > 0} />
              {canAnswer ? <LinkControls quoteId={id} canSwitchOff={access.link?.state === "ok"} /> : null}
            </SideRow>
          ) : null}
          <ZohoRow quote={quote} canAnswer={canAnswer} />
        </aside>
      </div>
      {/* Opened to do one step (from the board or My day): that dialog is what they came for. */}
      {step ? null : <Tour name="admin.quote" />}
    </StaffWorkspace>
  );
}

function Warn({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-ink">
      <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-danger" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

/** A request that came by email: how our email to the advisor and the button in it are doing. */
function EmailLink({ access: { email, link }, enteredBy, createdAt, waiting }: { access: LinkStatus; enteredBy: string | null; createdAt: string; /** The first email still waits its few minutes. */ waiting: boolean }) {
  return (
    <div className="space-y-2 text-[15px] text-ink">
      <p>
        Entered by {enteredBy || "the team"} on {formatDate(createdAt)}. The advisor opens it from a button in our email, without a password.
      </p>
      <p data-link-email={email?.status ?? "none"} className={email?.status === "failed" ? "font-semibold text-danger" : undefined}>
        {!email
          ? waiting
            ? "The email has not left yet."
            : "No email was put in the queue for this request. Press “Send the email again”."
          : email.status === "sent"
            ? `Email sent ${formatDate(email.sentAt ?? email.createdAt)}.`
            : email.status === "failed"
              ? "The email could not be sent. Check the address, then press “Send the email again”."
              : "The email is waiting to be sent. It usually leaves within a minute."}
      </p>
      <p data-link-state={link?.state ?? "none"} className="text-body">
        {!link
          ? "The button has no link yet: it is made when the email leaves."
          : link.state === "revoked"
            ? link.revokedReason === "staff"
              ? "The link was switched off by the team."
              : "The link was replaced by a newer email."
            : link.state === "expired"
              ? `The link stopped working on ${formatDate(link.expiresAt)}. The advisor can ask for a new one on the same page, or send the email again.`
              : `The button works until ${formatDate(link.expiresAt)}. ${link.uses ? `Opened ${link.uses === 1 ? "once" : `${link.uses} times`}, last on ${formatDate(link.lastUsedAt ?? "")}.` : "Not opened yet."}`}
      </p>
    </div>
  );
}

/** The Booking in Zoho CRM: its number, and what went wrong when something did. */
function ZohoRow({ quote, canAnswer }: { quote: Quote; canAnswer: boolean }) {
  const connected = zohoConfigured();
  // Sending the stage stopped after 8 refusals; "Try again" starts it again.
  const stuck = quote.stage_push_pending && quote.stage_push_attempts >= MAX_SYNC_TRIES;
  const gone = Boolean(quote.zoho_deal_id && quote.zoho_gone_at);
  const trouble = connected && (gone || stuck || Boolean(quote.crm_sync_error));
  const retry = canAnswer ? (
    <div className="mt-3">
      <RetryCrm quoteId={quote.id} />
    </div>
  ) : null;
  return (
    <SideRow name="zoho" icon={<Cloud aria-hidden />} label="Zoho" value={trouble ? "Needs attention" : !connected ? "Not connected" : quote.zoho_deal_id ? (quote.zoho_deal_number ?? "Booking created") : "Being created"} alert={trouble}>
      <div className="space-y-3 text-[15px] text-ink">
        {!connected ? (
          <p className="text-muted">Zoho CRM is not connected on this site, so no Booking is created.</p>
        ) : quote.zoho_deal_id ? (
          <>
            <p>
              Booking <strong className="font-semibold">{quote.zoho_deal_number ?? "created"}</strong>
              {quote.zoho_deal_name ? <span className="block text-muted">{quote.zoho_deal_name}</span> : null}
            </p>
            <a href={`${env.zohoCrmWebUrl}/tab/Potentials/${quote.zoho_deal_id}`} target="_blank" rel="noopener noreferrer" className="xm-link inline-flex min-h-11 items-center gap-1.5 font-semibold">
              Open in Zoho CRM <ExternalLink aria-hidden className="size-4 stroke-[2]" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
            {gone ? (
              <div role="alert" className="rounded-md bg-sunken p-4">
                <Warn>
                  <strong className="font-semibold">This Booking no longer exists in Zoho.</strong> It was looked for three times and not found, so the Hub stopped checking it. If it was restored in Zoho, press Try again.
                </Warn>
                {retry}
              </div>
            ) : stuck ? (
              <p className="font-semibold">The latest stage could not be sent to Zoho after {MAX_SYNC_TRIES} tries. The reason is below.</p>
            ) : quote.stage_push_pending ? (
              <p className="text-muted">The latest stage is on its way to Zoho.</p>
            ) : null}
          </>
        ) : (
          <p className="text-muted">{quote.crm_sync_error ? "This request is not in Zoho yet." : "The Booking is being created."}</p>
        )}
        {connected && quote.crm_sync_error ? (
          <div role="alert" className="rounded-md bg-sunken p-4">
            <Warn>{quote.crm_sync_error}</Warn>
            {retry}
          </div>
        ) : null}
        {quote.crm_notice ? <p className="rounded-md bg-sunken p-4 break-words">{quote.crm_notice}</p> : null}
      </div>
    </SideRow>
  );
}

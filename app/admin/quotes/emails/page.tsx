import type { Metadata } from "next";
import Link from "next/link";
import { MailCheck, Paperclip, TriangleAlert } from "lucide-react";
import { can, requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { quoteRef } from "@/lib/hub/quotes";
import { mailboxConfigured } from "@/lib/zoho/mail";
import { AdminHeader } from "@/components/admin/ui";
import { ViewOnly } from "@/components/admin/permissions";
import { AssignButtons } from "@/components/quotes/assign-email";
import { KeepFresh } from "@/components/quotes/staff-switch";
import { costaRicaWhen } from "@/lib/hub/quote-held";
import { Badge, EmptyState } from "@/components/ui/surface";
import { PAGE_SIZE, Pagination, pageFrom, pageRange } from "@/components/ui/pagination";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Emails to assign" };

/** Emails to the reservations mailbox that the Hub could not put on a request by itself. A person decides, in one click. */
export default async function EmailsToAssignPage({ searchParams }: PageProps<"/admin/quotes/emails">) {
  const viewer = await requirePermission("quotes");
  const sp = await searchParams;
  const other = sp.show === "other";
  const page = pageFrom(sp.page);
  const supabase = await createClient();
  const waiting = (rest: boolean) => {
    const query = supabase.from("hub_inbound_emails").select("*, suggested:hub_quote_requests!hub_inbound_emails_suggested_quote_id_fkey(id, title, zoho_deal_number)", { count: "exact" }).eq("state", "assign");
    return rest ? query.is("known_as", null).is("suggested_quote_id", null) : query.or("known_as.not.is.null,suggested_quote_id.not.is.null");
  };
  const [{ data: emails, count }, { count: rest }, { data: state }] = await Promise.all([
    waiting(other).order("received_at", { ascending: false }).order("id", { ascending: false }).range(...pageRange(page)).throwOnError(),
    waiting(!other).limit(1).throwOnError(),
    supabase.from("hub_mailbox_state").select("last_error").maybeSingle(),
  ]);
  const tabs = [
    { href: "/admin/quotes/emails", label: "From advisors", on: !other, count: other ? rest : count },
    { href: "/admin/quotes/emails?show=other", label: "Everything else", on: other, count: other ? count : rest },
  ];

  return (
    <>
      <KeepFresh />
      <AdminHeader back={{ href: "/admin/quotes", label: "Quotes" }} title="Emails to assign" description="New emails in the reservations mailbox. Say what each one is about. The mailbox itself never changes." />
      <ViewOnly>{null}</ViewOnly>
      {!mailboxConfigured() || state?.last_error ? (
        <p role="status" className="mb-5 flex items-start gap-3 rounded-md bg-sunken p-4 text-[16px] text-ink">
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-danger" />
          <span>{mailboxConfigured() ? "The Hub could not read the mailbox the last time it looked. It keeps trying. Until then, look for new emails in the mailbox." : "The reservations mailbox is not connected yet, so new emails do not show here."}</span>
        </p>
      ) : null}
      <nav aria-label="Show" className="mb-5 flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Link key={t.label} href={t.href} aria-current={t.on ? "page" : undefined} className={cn("inline-flex min-h-11 items-center rounded-pill px-4 font-ui text-[15px] font-semibold whitespace-nowrap transition-colors duration-120 ease-standard", t.on ? "bg-ink text-white" : "bg-sunken text-ink hover:bg-control")}>
            {t.label}
            {t.count ? <span className="ml-1.5 tabular-nums">({t.count})</span> : null}
          </Link>
        ))}
      </nav>

      {emails?.length ? (
        <>
          <ul className="space-y-4">
            {emails.map((e) => {
              const files = (e.attachments as { name: string }[] | null) ?? [];
              const sender = e.from_name || e.from_email || "Unknown sender";
              return (
                <li key={e.id} data-email={e.id} className="rounded-lg bg-card p-5 shadow-card md:p-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <p className="min-w-0 text-[16px] break-words text-body">
                      <strong className="font-semibold text-ink">{sender}</strong>
                      {e.from_name && e.from_email ? <span className="break-all text-muted"> · {e.from_email}</span> : null}
                    </p>
                    <p className="text-[15px] text-muted tabular-nums">{costaRicaWhen(e.received_at)}</p>
                  </div>
                  {e.known_as ? <Badge className="mt-2">{e.known_as === "hub" ? "Hub account" : "Known in Zoho"}</Badge> : null}
                  <h2 className="mt-3 font-ui text-[18px] font-semibold break-words text-ink">{e.subject || "No subject"}</h2>
                  {e.warning ? (
                    <p className="mt-2 flex items-start gap-2 text-[15px] text-danger">
                      <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75]" /> {e.warning}
                    </p>
                  ) : null}
                  {e.body.length > 320 ? (
                    <details className="group mt-2 text-[16px] text-body">
                      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                        <span className="line-clamp-3 break-words whitespace-pre-line group-open:hidden">{e.body}</span>
                        <span className="inline-flex min-h-11 items-center font-ui text-[15px] font-semibold text-link group-open:hidden">Read it all</span>
                        <span className="hidden min-h-11 items-center font-ui text-[15px] font-semibold text-link group-open:inline-flex">Show less</span>
                      </summary>
                      <p className="max-w-[75ch] break-words whitespace-pre-line">{e.body}</p>
                    </details>
                  ) : e.body ? (
                    <p className="mt-2 max-w-[75ch] text-[16px] break-words whitespace-pre-line text-body">{e.body}</p>
                  ) : null}
                  {files.length ? (
                    <p className="mt-3 flex items-start gap-2 text-[15px] break-all text-muted">
                      <Paperclip aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75]" /> {files.map((f) => f.name).join(", ")}
                    </p>
                  ) : null}
                  {can(viewer, "quotes", "update") ? <AssignButtons emailId={e.id} sender={sender} suggested={e.suggested ? { id: e.suggested.id, ref: quoteRef(e.suggested), title: e.suggested.title } : null} /> : null}
                </li>
              );
            })}
          </ul>
          <Pagination base="/admin/quotes/emails" params={{ show: other ? "other" : undefined }} page={page} total={count ?? 0} size={PAGE_SIZE} noun={["email", "emails"]} />
        </>
      ) : (
        <EmptyState icon={<MailCheck />} title="Nothing to assign" body={other ? "Emails from people the Hub does not know show here." : "Answers to a quote email go to their request by themselves. Other emails from advisors show here."} />
      )}
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { MessagesSquare, Plus } from "lucide-react";
import { requireQuotesAccess } from "@/lib/auth";
import { listMyQuotes } from "@/lib/hub/quotes";
import { Page, PageHeader } from "@/components/shell/app-shell";
import { Tour } from "@/components/shell/tour";
import { QuoteRow } from "@/components/quotes/quote-bits";
import { Button } from "@/components/ui/button";
import { Pagination, pageFrom, pageRange } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/surface";
import { CancellationPolicyFooter } from "@/components/quotes/cancellation-policy";
import { getCancellationPolicy } from "@/lib/hub/cancellation-policy-faq";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Quotes" };

const VIEWS = [
  { key: "open", label: "In progress" },
  { key: "closed", label: "Finished" },
] as const;

export default async function QuotesPage({ searchParams }: PageProps<"/quotes">) {
  const viewer = await requireQuotesAccess("/quotes");
  const sp = await searchParams;
  const closed = sp.show === "closed";
  const page = pageFrom(sp.page);
  const [from, to] = pageRange(page);
  // The other view is only counted, so the tabs can say how many it holds.
  const [{ rows, total }, other, policy] = await Promise.all([
    listMyQuotes(viewer.id, { closed, from, to }),
    listMyQuotes(viewer.id, { closed: !closed, from: 0, to: 0 }),
    getCancellationPolicy(),
  ]);
  const counts = { open: closed ? other.total : total, closed: closed ? total : other.total };
  const any = counts.open + counts.closed > 0;
  const newButton = (
    <Button asChild size="lg" data-tour="quote-new">
      <Link href="/quotes/new">
        <Plus aria-hidden /> Request a quote
      </Link>
    </Button>
  );

  return (
    <Page className="max-w-[1040px]">
      {/* Room on the right for the bell. */}
      <div className="lg:pr-16">
        <PageHeader title="Quotes" lead="Tell us about your client's trip. Our team prepares the quote and answers you here." actions={any ? newButton : undefined} />
      </div>

      {!any ? (
        <EmptyState icon={<MessagesSquare />} title="No requests yet" body="Send the first one. It takes about two minutes, and you can leave open what you do not know yet." action={newButton} />
      ) : (
        <>
          <nav data-tour="quote-views" aria-label="Show" className="mb-4 flex flex-wrap gap-2">
            {VIEWS.map((v) => (
              <Link
                key={v.key}
                href={v.key === "open" ? "/quotes" : "/quotes?show=closed"}
                aria-current={(v.key === "closed") === closed ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center gap-2 rounded-pill px-4 font-ui text-[16px] font-semibold transition-colors duration-120 ease-standard",
                  (v.key === "closed") === closed ? "bg-ink text-white" : "bg-sunken text-ink hover:bg-control",
                )}
              >
                {v.label} <span className="tabular-nums opacity-70">{counts[v.key]}</span>
              </Link>
            ))}
          </nav>
          {rows.length ? (
            <>
              <ul data-tour="quote-list" className="divide-y divide-line">
                {rows.map((q) => (
                  <li key={q.id}>
                    <QuoteRow quote={q} href={`/quotes/${q.id}`} unread={q.agent_unread} />
                  </li>
                ))}
              </ul>
              <Pagination base="/quotes" params={{ show: closed ? "closed" : undefined }} page={page} total={total} noun={["request", "requests"]} />
            </>
          ) : (
            <p className="rounded-lg bg-sunken p-6 text-[16px] text-body">{closed ? "No finished requests yet." : "Nothing in progress. Send a new request whenever you need."}</p>
          )}
        </>
      )}
      <CancellationPolicyFooter policy={policy} />
      <Tour name="hub.quotes" />
    </Page>
  );
}

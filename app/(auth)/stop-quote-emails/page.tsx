import type { Metadata } from "next";
import { createServiceClient } from "@/lib/supabase/server";
import { StopQuoteEmailsForm } from "@/components/quotes/stop-quote-emails-form";

export const metadata: Metadata = { title: "Emails about this quote", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/**
 * Where "Stop sending me emails about this quote" leads, for a person in copy.
 * Opening the page changes nothing (mail scanners open links): the button does.
 */
export default async function StopQuoteEmailsPage({ searchParams }: PageProps<"/stop-quote-emails">) {
  const sp = await searchParams;
  const token = typeof sp.t === "string" && /^[0-9a-f-]{36}$/i.test(sp.t) ? sp.t : null;
  const { data: person } = token ? await createServiceClient().from("hub_quote_colleagues").select("removed_by, quote_id").eq("stop_token", token).maybeSingle().throwOnError() : { data: null };
  const { data: quote } = person ? await createServiceClient().from("hub_quote_requests").select("title").eq("id", person.quote_id).maybeSingle() : { data: null };
  return (
    <>
      <h1 className="xm-title-sm">Emails about this quote</h1>
      {token && person ? (
        <StopQuoteEmailsForm token={token} title={quote?.title ?? null} removedBy={person.removed_by} />
      ) : (
        <p className="mt-3 text-[16px] text-body">This link is not complete, or the quote it belongs to no longer exists. Open it again from the email. If the quote is gone, you will get no more emails about it.</p>
      )}
    </>
  );
}

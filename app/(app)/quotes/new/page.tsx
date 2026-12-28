import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireCompletedProfile } from "@/lib/auth";
import { getFamTrip, getOffer } from "@/lib/hub/queries";
import { todayAnywhere } from "@/lib/hub/quote-dates";
import { Page, PageHeader } from "@/components/shell/app-shell";
import { Tour } from "@/components/shell/tour";
import { QuoteForm, type QuotePrefill, type QuoteSource } from "@/components/quotes/quote-form";
import { offerPrefill } from "@/lib/hub/selling";
import { getCommissionLine } from "@/lib/hub/commission-line";
import { CancellationPolicyFooter } from "@/components/quotes/cancellation-policy";
import { getCancellationPolicy } from "@/lib/hub/cancellation-policy-faq";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Request a quote" };

const SLUG = /^[a-z0-9-]{1,160}$/;

export default async function NewQuotePage({ searchParams }: PageProps<"/quotes/new">) {
  const sp = await searchParams;
  const offerSlug = typeof sp.offer === "string" && SLUG.test(sp.offer) ? sp.offer : null;
  const famSlug = typeof sp.fam === "string" && SLUG.test(sp.fam) ? sp.fam : null;
  // An advisor who has not completed their profile comes back to this same form afterwards.
  // From "Quote a trip like this" at the end of a masterclass.
  const courseSlug = typeof sp.course === "string" && SLUG.test(sp.course) ? sp.course : null;
  const back = offerSlug ? `/quotes/new?offer=${offerSlug}` : famSlug ? `/quotes/new?fam=${famSlug}` : courseSlug ? `/quotes/new?course=${courseSlug}` : "/quotes/new";
  await requireCompletedProfile(back);

  let source: QuoteSource | null = null;
  let prefill: QuotePrefill | null = null;
  if (offerSlug) {
    const offer = await getOffer(offerSlug);
    if (offer) {
      source = { kind: "offer", slug: offer.slug, title: offer.title };
      // The offer's nights and places start the request; the advisor can change them.
      prefill = offerPrefill(offer);
    }
  } else if (famSlug) {
    const trip = await getFamTrip(famSlug);
    if (trip) source = { kind: "fam_trip", slug: trip.slug, title: trip.title };
  } else if (courseSlug) {
    // Only a course this advisor can open (RLS). The database checks again when the request is saved.
    const { data: course } = await (await createClient()).from("courses").select("slug, title").eq("slug", courseSlug).eq("status", "published").maybeSingle();
    if (course) source = { kind: "course", slug: course.slug, title: course.title };
  }
  const [commission, policy] = await Promise.all([getCommissionLine(), getCancellationPolicy()]);

  return (
    <Page className="max-w-[860px]">
      <Link href="/quotes" className="mb-4 inline-flex min-h-11 items-center gap-1 font-ui text-[16px] font-semibold text-link hover:text-link-hover">
        <ChevronLeft aria-hidden className="size-5 stroke-[2]" /> Quotes
      </Link>
      <PageHeader title="Request a quote" lead="Tell us what you know. Leave the rest open and we will ask." />
      <QuoteForm source={source} clientKey={randomUUID()} minDate={todayAnywhere()} prefill={prefill} commission={commission} />
      <CancellationPolicyFooter policy={policy} />
      <Tour name="hub.quote-new" />
    </Page>
  );
}

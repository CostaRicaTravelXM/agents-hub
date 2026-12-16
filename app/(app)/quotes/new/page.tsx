import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireCompletedProfile } from "@/lib/auth";
import { getFamTrip, getOffer } from "@/lib/hub/queries";
import { Page, PageHeader } from "@/components/shell/app-shell";
import { QuoteForm, type QuoteSource } from "@/components/quotes/quote-form";

export const metadata: Metadata = { title: "Request a quote" };

const SLUG = /^[a-z0-9-]{1,160}$/;

export default async function NewQuotePage({ searchParams }: PageProps<"/quotes/new">) {
  const sp = await searchParams;
  const offerSlug = typeof sp.offer === "string" && SLUG.test(sp.offer) ? sp.offer : null;
  const famSlug = typeof sp.fam === "string" && SLUG.test(sp.fam) ? sp.fam : null;
  // An advisor who has not completed their profile comes back to this same form afterwards.
  const back = offerSlug ? `/quotes/new?offer=${offerSlug}` : famSlug ? `/quotes/new?fam=${famSlug}` : "/quotes/new";
  await requireCompletedProfile(back);

  let source: QuoteSource | null = null;
  if (offerSlug) {
    const offer = await getOffer(offerSlug);
    if (offer) source = { kind: "offer", slug: offer.slug, title: offer.title };
  } else if (famSlug) {
    const trip = await getFamTrip(famSlug);
    if (trip) source = { kind: "fam_trip", slug: trip.slug, title: trip.title };
  }

  return (
    <Page className="max-w-[860px]">
      <Link href="/quotes" className="mb-4 inline-flex min-h-11 items-center gap-1 font-ui text-[16px] font-semibold text-link hover:text-link-hover">
        <ChevronLeft aria-hidden className="size-5 stroke-[2]" /> Quotes
      </Link>
      <PageHeader title="Request a quote" lead="Tell us what you know. Leave the rest open and we will ask." />
      <QuoteForm source={source} />
    </Page>
  );
}

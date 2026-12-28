import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { getOfferForPage } from "@/lib/hub/queries";
import { prefilledCtaUrl } from "@/lib/hub/cta";
import { InterestPage } from "@/components/hub/interest-page";

export const metadata: Metadata = { title: "I'm interested" };

export default async function OfferInterestPage({ params, searchParams }: PageProps<"/offers/[slug]/interest">) {
  const viewer = await requireViewer();
  const { slug } = await params;
  // ?preview=1 lets staff follow the button of an offer advisors cannot see yet.
  const found = await getOfferForPage(slug, (await searchParams).preview === "1");
  if (!found) notFound();
  const offer = found.item;
  return (
    <InterestPage
      back={{ href: `/offers/${offer.slug}${found.live ? "" : "?preview=1"}`, label: offer.title }}
      heading={offer.cta_label || "I'm interested"}
      itemTitle={offer.title}
      formUrl={prefilledCtaUrl(offer.cta_url, { first_name: viewer.profile.first_name, last_name: viewer.profile.last_name, email: viewer.email, company: viewer.profile.company, is_independent: viewer.profile.is_independent })}
      mailto={`mailto:sales@travelxm.com?subject=${encodeURIComponent(`Offer: ${offer.title}`)}`}
    />
  );
}

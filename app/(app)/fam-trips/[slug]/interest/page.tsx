import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { getFamTripAccess, getFamTripForPage } from "@/lib/hub/queries";
import { prefilledCtaUrl } from "@/lib/hub/cta";
import { InterestPage } from "@/components/hub/interest-page";
import { famApplicationsOpen } from "@/lib/hub/selling";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Register interest" };

export default async function FamTripInterestPage({ params, searchParams }: PageProps<"/fam-trips/[slug]/interest">) {
  const viewer = await requireViewer();
  const { slug } = await params;
  // ?preview=1 lets staff follow the button of a trip advisors cannot see yet.
  const found = await getFamTripForPage(slug, (await searchParams).preview === "1");
  if (!found) notFound();
  const trip = found.item;
  const q = found.live ? "" : "?preview=1";
  // Group trips: the form is for members only. Never render its link for anyone else.
  const access = await getFamTripAccess(trip.id);
  if (!access.canApply) redirect(`/fam-trips/${trip.slug}${q}`);
  // After the last day to apply the form is no longer offered. A draft being previewed still shows it.
  if (found.live && !famApplicationsOpen(trip)) redirect(`/fam-trips/${trip.slug}`);
  // So the team can follow up: who opened this form today. The database keeps one
  // row per advisor, trip and day, and ignores the team's own visits. Never blocks the page.
  if (found.live) {
    try {
      await (await createClient()).rpc("hub_fam_interest_opened", { p_trip: trip.id });
    } catch {
      // The form matters more than the record.
    }
  }
  return (
    <InterestPage
      back={{ href: `/fam-trips/${trip.slug}${q}`, label: trip.title }}
      heading="Register your interest"
      itemTitle={trip.title}
      formUrl={prefilledCtaUrl(trip.cta_url, { first_name: viewer.profile.first_name, last_name: viewer.profile.last_name, email: viewer.email, company: viewer.profile.company, is_independent: viewer.profile.is_independent })}
      mailto={`mailto:sales@travelxm.com?subject=${encodeURIComponent(`Costa Rica FAM interest: ${trip.title}`)}`}
    />
  );
}

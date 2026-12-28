import Link from "next/link";
import { ArrowRight, MessagesSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type CourseNextStepOffer = { slug: string; title: string };

/**
 * The one next step after a finished masterclass: the offer the team linked to
 * it while that offer is current, or else a quote request that remembers the
 * masterclass. Shown beside the certificate, never instead of it.
 */
export function CourseNextStep({ courseSlug, kind, offer, className }: { courseSlug: string; kind: "masterclass" | "course"; offer: CourseNextStepOffer | null; className?: string }) {
  return (
    <section aria-labelledby="next-step-heading" data-course-next-step={offer ? "offer" : "quote"} className={cn("rounded-lg bg-card p-5 shadow-card md:p-6", className)}>
      <h2 id="next-step-heading" className="font-ui text-[20px] leading-snug font-semibold text-ink">
        Your next step
      </h2>
      {offer ? (
        <>
          <p className="mt-1 text-[16px] text-body">
            You finished this {kind}. There is an offer that goes with it: <span className="font-semibold text-ink">{offer.title}</span>.
          </p>
          <Button asChild size="lg" className="mt-4 w-full sm:w-auto">
            <Link href={`/offers/${offer.slug}`}>
              See the offer <ArrowRight aria-hidden />
            </Link>
          </Button>
        </>
      ) : (
        <>
          <p className="mt-1 text-[16px] text-body">You finished this {kind}. Have a client in mind? Tell us about the trip and our team prepares the quote.</p>
          <Button asChild size="lg" className="mt-4 w-full sm:w-auto">
            <Link href={`/quotes/new?course=${courseSlug}`}>
              <MessagesSquare aria-hidden /> Quote a trip like this
            </Link>
          </Button>
        </>
      )}
    </section>
  );
}

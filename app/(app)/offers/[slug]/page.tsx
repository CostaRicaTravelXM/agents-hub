import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Check, Download, FileText, Image as ImageIcon, MessagesSquare, Minus } from "lucide-react";
import { requireViewer } from "@/lib/auth";
import { getOffer, getOfferForPage } from "@/lib/hub/queries";
import { hubToday } from "@/lib/hub/today";
import { PreviewBanner } from "@/components/hub/preview-banner";
import { renderRichText } from "@/lib/rich-text";
import { DetailHero } from "@/components/hub/detail-hero";
import { DetailLayout, DetailSection } from "@/components/hub/detail-layout";
import { ExternalLink } from "@/components/hub/external-link";
import { StickyCta } from "@/components/hub/sticky-cta";
import { Button } from "@/components/ui/button";
import { isImageFile } from "@/lib/media";
import { formatBytes, formatDate } from "@/lib/utils";
import { offerHasPitch } from "@/lib/hub/selling";
import { getCommissionLine } from "@/lib/hub/commission-line";
import { CommissionLine } from "@/components/hub/commission-line";
import { Tag } from "@/components/ui/surface";

export async function generateMetadata({ params }: PageProps<"/offers/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const offer = await getOffer(slug);
  return { title: offer ? offer.title : "Offer" };
}

export default async function OfferPage({ params, searchParams }: PageProps<"/offers/[slug]">) {
  await requireViewer();
  const { slug } = await params;
  // Staff open a draft or a not-yet-started offer from Admin with ?preview=1. Advisors get not-found.
  const preview = (await searchParams).preview === "1";
  const found = await getOfferForPage(slug, preview);
  if (!found) notFound();
  const offer = found.item;
  const previewing = !found.live;
  const q = previewing ? "?preview=1" : "";

  const window = offer.valid_until
    ? `Valid until ${formatDate(offer.valid_until)}`
    : offer.valid_from
      ? `From ${formatDate(offer.valid_from)}`
      : "Available now";
  const body = renderRichText(offer.body);
  const commission = await getCommissionLine();
  const hasPitch = offerHasPitch(offer);
  const fileUrl = `/api/hub/offers/${offer.id}/file`;
  // A flyer picture is shown on the page; a PDF opens in a new tab.
  const flyer = offer.file_key ? isImageFile(offer.file_name, offer.file_key) : false;
  const openFile = flyer ? (
    <>
      <ImageIcon aria-hidden /> Open the flyer
    </>
  ) : (
    <>
      <FileText aria-hidden /> Open the details (PDF)
    </>
  );
  const primary = offer.cta_url ? (
    <Button asChild size="lg" block>
      <Link href={`/offers/${offer.slug}/interest${q}`}>
        {offer.cta_label || "I'm interested"} <ArrowRight aria-hidden />
      </Link>
    </Button>
  ) : offer.file_key ? (
    <Button asChild size="lg" block>
      <a href={fileUrl} target="_blank" rel="noopener noreferrer">
        {openFile}
      </a>
    </Button>
  ) : offer.link_url ? (
    <Button asChild size="lg" block>
      <a href={offer.link_url} target="_blank" rel="noopener noreferrer">
        Open the offer (new tab) <ArrowRight aria-hidden />
      </a>
    </Button>
  ) : null;

  const secondary = (
    <ul className="space-y-3">
      <li>
        <Button asChild variant="secondary" size="lg" block>
          <Link href={`/quotes/new?offer=${offer.slug}`}>
            <MessagesSquare aria-hidden /> Request a quote for this
          </Link>
        </Button>
        <CommissionLine line={commission} className="mt-2" />
      </li>
      {offer.cta_url && offer.file_key && !flyer ? (
        <li>
          <Button asChild variant="secondary" size="lg" block>
            <a href={fileUrl} target="_blank" rel="noopener noreferrer">
              {openFile}
            </a>
          </Button>
        </li>
      ) : null}
      {offer.file_key ? (
        <li className="text-[15px] text-muted">
          <a href={`${fileUrl}?mode=download`} className="xm-link inline-flex min-h-11 items-center gap-1.5 font-semibold">
            <Download aria-hidden className="size-4 stroke-[2]" /> Download {flyer ? "the flyer" : (offer.file_name ?? "the PDF")}
            {offer.file_size ? ` (${formatBytes(offer.file_size)})` : ""}
          </a>
        </li>
      ) : null}
      {offer.link_url && (offer.cta_url || offer.file_key) ? (
        <li className="text-[15px]">
          <ExternalLink href={offer.link_url} className="xm-link font-semibold">
            More about this offer
          </ExternalLink>
        </li>
      ) : null}
    </ul>
  );

  return (
    <article>
      {previewing ? (
        <PreviewBanner
          gone={offer.status === "archived" || Boolean(offer.valid_until && offer.valid_until < hubToday())}
          editHref={`/admin/offers/${offer.id}`}
        />
      ) : null}
      <DetailHero
        back={{ href: "/offers", label: "Current Offers" }}
        imageKey={offer.image_key}
        imageLabel="Offer photo"
        meta={window}
        title={offer.title}
        subtitle={offer.excerpt}
        viewTransitionName={`offer-${offer.id}`}
      />
      <DetailLayout
        aside={
          (
            <div className="hidden rounded-lg bg-card p-6 shadow-raised lg:block">
              <h2 className="font-ui text-[20px] font-semibold text-ink">{window}</h2>
              {primary ? <div className="mt-5">{primary}</div> : null}
              <div className="mt-4">{secondary}</div>
            </div>
          )
        }
      >
        {flyer ? (
          <DetailSection title="The flyer">
            <a href={fileUrl} target="_blank" rel="noopener noreferrer" className="group block overflow-hidden rounded-lg bg-sunken shadow-card">
              {/* The file route hands the browser a short-lived link to the private file; next/image cannot follow it. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fileUrl} alt={`${offer.title}: the flyer`} className="block h-auto w-full transition-[scale] duration-500 ease-standard group-hover:scale-[1.01]" />
              <span className="sr-only">Opens full size in a new tab</span>
            </a>
          </DetailSection>
        ) : null}
        {body ? (
          <DetailSection title="The offer">
            <div className="xm-prose md:text-[18px]" dangerouslySetInnerHTML={{ __html: body }} />
          </DetailSection>
        ) : offer.excerpt ? (
          <DetailSection title="The offer">
            <p className="xm-body-sm md:text-[18px]">{offer.excerpt}</p>
          </DetailSection>
        ) : null}
        {hasPitch ? (
          <DetailSection title="At a glance">
            <div data-offer-pitch className="rounded-lg bg-card p-5 shadow-card md:p-6">
              <dl className="grid gap-x-5 gap-y-4 sm:grid-cols-[130px_minmax(0,1fr)] sm:items-baseline">
                {offer.nights ? (
                  <div className="min-w-0 sm:contents">
                    <dt className="text-[15px] text-muted">Length</dt>
                    <dd className="mt-0.5 text-[17px] font-semibold text-ink sm:mt-0">
                      {offer.nights} {offer.nights === 1 ? "night" : "nights"}
                    </dd>
                  </div>
                ) : null}
                {offer.places.length ? (
                  <div className="min-w-0 sm:contents">
                    <dt className="text-[15px] text-muted">Places</dt>
                    <dd className="mt-1.5 flex flex-wrap gap-2 sm:mt-0">
                      {offer.places.map((p) => (
                        <Tag key={p}>{p}</Tag>
                      ))}
                    </dd>
                  </div>
                ) : null}
                {offer.ideal_client ? (
                  <div className="min-w-0 sm:contents">
                    <dt className="text-[15px] text-muted">Who it suits</dt>
                    <dd className="mt-0.5 text-[16px] leading-[1.55] break-words text-ink sm:mt-0">{offer.ideal_client}</dd>
                  </div>
                ) : null}
              </dl>
              {offer.included.length || offer.not_included.length ? (
                <div className={`grid gap-6 sm:grid-cols-2 ${offer.nights || offer.places.length || offer.ideal_client ? "mt-5 border-t border-line pt-5" : ""}`}>
                  {offer.included.length ? (
                    <div className="min-w-0">
                      <h3 className="font-ui text-[16px] font-semibold text-ink">Included</h3>
                      <ul className="mt-2 space-y-2">
                        {offer.included.map((line) => (
                          <li key={line} className="flex items-start gap-2.5 text-[16px] leading-[1.45] break-words text-body">
                            <Check aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[2] text-ink" /> <span className="min-w-0">{line}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {offer.not_included.length ? (
                    <div className="min-w-0">
                      <h3 className="font-ui text-[16px] font-semibold text-ink">Not included</h3>
                      <ul className="mt-2 space-y-2">
                        {offer.not_included.map((line) => (
                          <li key={line} className="flex items-start gap-2.5 text-[16px] leading-[1.45] break-words text-body">
                            <Minus aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[2] text-muted" /> <span className="min-w-0">{line}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </DetailSection>
        ) : null}
        <DetailSection title="Dates">
          <p className="xm-body-sm md:text-[18px]">
            {offer.valid_from ? `Starts ${formatDate(offer.valid_from)}. ` : ""}
            {offer.valid_until ? `Ends ${formatDate(offer.valid_until)}.` : "No end date announced."}
          </p>
        </DetailSection>
        <div className="mt-8 lg:hidden">{secondary}</div>
      </DetailLayout>
      {primary ? <StickyCta>{primary}</StickyCta> : null}
    </article>
  );
}

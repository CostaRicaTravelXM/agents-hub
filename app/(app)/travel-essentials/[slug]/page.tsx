import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Clock } from "lucide-react";
import { requireViewer } from "@/lib/auth";
import { getEssential, getPairs } from "@/lib/hub/essentials-queries";
import { COMMISSION_DISCLOSURE, LAYER_LABEL, buildShareMessage, commissionDisclosureOn, normalizeAmazonUrl, productCountLabel } from "@/lib/hub/essentials";
import { DetailHero } from "@/components/hub/detail-hero";
import { DetailLayout } from "@/components/hub/detail-layout";
import { EssentialGuide, guideAnchors } from "@/components/hub/essentials-guide";
import { EssentialsMotion } from "@/components/hub/essentials-motion";
import { EssentialActions } from "@/components/hub/essentials-share";
import { StickyCta } from "@/components/hub/sticky-cta";

export async function generateMetadata({ params }: PageProps<"/travel-essentials/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const item = await getEssential(slug);
  return { title: item ? item.title : "Travel Essentials" };
}

function ComingSoon({ className }: { className?: string }) {
  return (
    <div className={className}>
      <p className="flex items-center gap-2 font-ui text-[20px] font-semibold text-ink">
        <Clock aria-hidden className="size-5 stroke-[1.75] text-muted" /> Coming soon
      </p>
      <p className="mt-2 text-[16px] leading-[1.55] text-body">The Amazon list for this collection is being prepared. You can read the guide now. The buttons to share it and open it will appear here.</p>
    </div>
  );
}

export default async function EssentialPage({ params }: PageProps<"/travel-essentials/[slug]">) {
  await requireViewer();
  const { slug } = await params;
  const item = await getEssential(slug);
  if (!item) notFound();

  const { guide } = item;
  const pairs = await getPairs(guide.pairs.filter((s) => s !== item.slug));
  // The database only stores Amazon addresses; checked again so nothing else can ever become a button.
  const url = normalizeAmazonUrl(item.amazon_url);
  const disclosure = commissionDisclosureOn();
  const message = url
    ? buildShareMessage({
        title: item.title,
        description: item.description,
        url,
        disclosure,
      })
    : "";

  const contents = [
    ...guide.sections.map((s, i) => ({
      href: `#${guideAnchors.section(i)}`,
      label: s.heading,
      detail: s.products.length ? String(s.products.length) : "",
    })),
    ...(guide.skip.length
      ? [
          {
            href: `#${guideAnchors.skip}`,
            label: "You do not need to buy",
            detail: "",
          },
        ]
      : []),
    ...(guide.luggage.length
      ? [
          {
            href: `#${guideAnchors.luggage}`,
            label: "Before you pack the suitcase",
            detail: "",
          },
        ]
      : []),
    ...(guide.note ? [{ href: `#${guideAnchors.note}`, label: "Good to know", detail: "" }] : []),
    ...(pairs.length
      ? [
          {
            href: `#${guideAnchors.pairs}`,
            label: "Pairs well with",
            detail: "",
          },
        ]
      : []),
  ];

  const amazonLine = (
    <p className="text-[15px] leading-[1.55] text-muted">
      Products open on Amazon, in a new tab. You and your clients buy there, not in the Hub.
      {disclosure ? <span className="mt-2 block">{COMMISSION_DISCLOSURE}</span> : null}
    </p>
  );

  return (
    <article>
      <EssentialsMotion className="xm-enter-title">
        <DetailHero
          back={{ href: "/travel-essentials", label: "Travel Essentials" }}
          imageKey={item.image_key}
          imageAlt={item.image_alt ?? ""}
          imageLabel="Cover photo"
          meta={[LAYER_LABEL[item.layer], productCountLabel(item.productCount), url ? null : "Coming soon"].filter(Boolean).join(" · ")}
          title={item.title}
          subtitle={item.intro ?? item.description}
          viewTransitionName={`essential-${item.id}`}
        />
        <DetailLayout
          aside={
            <div className="hidden lg:block">
              <div className="rounded-lg bg-card p-6 shadow-raised">
                {url ? (
                  <>
                    <h2 className="font-ui text-[20px] font-semibold text-ink">Share it or shop it</h2>
                    <EssentialActions className="mt-5" title={item.title} url={url} message={message} />
                    <div className="mt-4">{amazonLine}</div>
                  </>
                ) : (
                  <ComingSoon />
                )}
              </div>
              {contents.length ? (
                <nav aria-label="In this guide" data-toc className="mt-6 px-2">
                  <h2 className="font-ui text-[16px] font-semibold text-ink">In this guide</h2>
                  <ul className="mt-2">
                    {contents.map((c) => (
                      <li key={c.href}>
                        <a
                          href={c.href}
                          className="relative flex min-h-11 items-center justify-between gap-3 border-b border-line py-2 text-[16px] leading-snug text-body transition-colors duration-120 ease-standard before:absolute before:top-1/2 before:-left-2 before:h-5 before:w-0.5 before:-translate-y-1/2 before:scale-y-50 before:rounded-pill before:bg-ink before:opacity-0 before:transition-[opacity,scale] before:duration-200 before:ease-standard hover:text-ink aria-[current=location]:text-ink aria-[current=location]:before:scale-y-100 aria-[current=location]:before:opacity-100"
                        >
                          <span>{c.label}</span>
                          {c.detail ? <span className="shrink-0 text-[15px] text-muted tabular-nums">{c.detail}</span> : null}
                        </a>
                      </li>
                    ))}
                  </ul>
                </nav>
              ) : null}
            </div>
          }
        >
          {url ? null : <ComingSoon className="mb-8 rounded-lg bg-sunken p-5 lg:hidden" />}
          <EssentialGuide
            guide={guide}
            pairs={pairs.map((p) => ({
              slug: p.slug,
              title: p.title,
              image_key: p.image_key,
              productCount: p.productCount,
            }))}
          />
          <div className="mt-10 border-t border-line pt-6">
            {guide.sections.some((s) => s.products.some((p) => p.image_url)) ? <p className="mb-2 text-[15px] leading-[1.55] text-muted">Product pictures and names are from Amazon.</p> : null}
            {amazonLine}
          </div>
        </DetailLayout>
        {url ? (
          <StickyCta className="xm-bar-in">
            <EssentialActions compact title={item.title} url={url} message={message} />
          </StickyCta>
        ) : null}
      </EssentialsMotion>
    </article>
  );
}

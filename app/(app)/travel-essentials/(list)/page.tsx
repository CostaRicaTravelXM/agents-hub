import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, Send, ShoppingBag } from "lucide-react";
import { requireViewer } from "@/lib/auth";
import { listEssentials, type Essential } from "@/lib/hub/essentials-queries";
import { LAYERS, LAYER_INTRO, LAYER_LABEL, productCountLabel, type Layer } from "@/lib/hub/essentials";
import { Page } from "@/components/shell/app-shell";
import { Tour } from "@/components/shell/tour";
import { EssentialsMotion } from "@/components/hub/essentials-motion";
import { MediaCard } from "@/components/hub/media-card";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState } from "@/components/ui/surface";
import { mediaUrl } from "@/lib/media";

export const metadata: Metadata = { title: "Travel Essentials" };

const anchor: Record<Layer, string> = { general: "general", region: "by-region", activity: "by-activity" };

function PathCard({ tour, icon, tint, title, body, href, action }: { tour: string; icon: React.ReactNode; tint: string; title: string; body: string; href: string; action: string }) {
  const label = (
    <>
      {action} <ArrowRight aria-hidden className="transition-[translate] duration-200 ease-standard group-hover:translate-x-0.5" />
    </>
  );
  return (
    <div data-tour={tour} className="flex flex-col gap-4 rounded-lg border border-line bg-card p-5 sm:flex-row md:p-6">
      <span aria-hidden className={`grid size-12 shrink-0 place-items-center rounded-md text-ink md:size-14 ${tint}`}>
        {icon}
      </span>
      <div className="min-w-0">
        <h2 className="font-ui text-[20px] leading-[1.25] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
        <p className="mt-2 text-[16px] leading-[1.55] text-body md:text-[17px]">{body}</p>
        {/* The label carries a collection's title, so it may run to two lines on a phone: full width there keeps it to two. */}
        <Button asChild variant="secondary" className="group mt-4 h-auto min-h-12 w-full justify-between py-2 text-left whitespace-normal sm:w-auto sm:justify-center">
          {/* A link to a part of this page is a plain anchor, so it glides there like the others. */}
          {href.startsWith("#") ? <a href={href}>{label}</a> : <Link href={href}>{label}</Link>}
        </Button>
      </div>
    </div>
  );
}

export default async function TravelEssentialsPage() {
  await requireViewer();
  const all = await listEssentials();
  const groups = LAYERS.map((layer) => ({ layer, items: all.filter((e) => e.layer === layer) })).filter((g) => g.items.length);
  const first = groups[0]?.items[0] ?? null;
  // The first list with a cover, in the order advisors see them.
  const heroPhoto = mediaUrl(groups.flatMap((g) => g.items).find((e) => e.image_key)?.image_key);
  const anyLink = all.some((e) => e.amazon_url);
  // Only published collections reach this page, so a kind with none (all still drafts) has no group and no chip.
  const hasRegions = groups.some((g) => g.layer === "region");
  const hasActivities = groups.some((g) => g.layer === "activity");
  // The sentence only promises the kinds of list that exist today.
  const matches = ["one general list", ...(hasRegions ? ["the regions they visit"] : []), ...(hasActivities ? ["the tours they booked"] : [])];
  const matchText = matches.length > 1 ? `${matches.slice(0, -1).join(", ")} and ${matches[matches.length - 1]}` : matches[0];

  return (
    <Page>
      <EssentialsMotion>
        <header className="grid overflow-hidden rounded-lg border border-line lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
          <div className="p-6 md:p-10 lg:py-14">
            <h1 className="xm-enter xm-title max-w-[18ch] text-balance">Pack right for Costa Rica, and help your clients do the same.</h1>
            <p className="xm-enter xm-lead mt-4 max-w-[52ch] text-body">Packing lists written by TravelXM&rsquo;s team in Costa Rica. Find what you need for your next FAM trip, or send a list to a client in one link.</p>
            {all.length ? (
              <div className="xm-enter mt-6 [animation-delay:60ms]">
                <Button asChild size="lg" className="group w-full sm:w-auto">
                  <a href="#collections" data-focus={`${anchor[groups[0].layer]}-title`}>
                    See the {all.length} packing lists <ArrowDown aria-hidden className="transition-[translate] duration-200 ease-standard group-hover:translate-y-0.5" />
                  </a>
                </Button>
              </div>
            ) : null}
            <p className="xm-enter mt-5 text-[15px] text-muted [animation-delay:60ms]">Products open on Amazon, in a new tab. Nothing is sold inside the Hub.</p>
          </div>
          <div className="relative min-h-[200px] overflow-hidden bg-sunken lg:min-h-0">
            {heroPhoto ? (
              <Image src={heroPhoto} alt="" fill priority sizes="(min-width: 1024px) 520px, 100vw" className="xm-enter-photo object-cover" />
            ) : (
              <div className="xm-photo-slot absolute inset-0">
                <span className="xm-photo-slot__label">Travel Essentials</span>
              </div>
            )}
          </div>
        </header>

        {all.length ? (
          <>
            <div className="mt-5 grid gap-5 md:grid-cols-2">
              <PathCard
                tour="essentials-you"
                icon={<ShoppingBag className="size-6 stroke-[1.75]" />}
                tint="bg-sunset/20"
                title="For you: shop for your own trip"
                body="Getting ready for a FAM trip? Open a list, read what the place asks for, and order what you are missing on Amazon."
                href={first ? `/travel-essentials/${first.slug}` : "#collections"}
                action={first ? `Start with ${first.title}` : "See the packing lists"}
              />
              <PathCard
                tour="essentials-clients"
                icon={<Send className="size-6 stroke-[1.75]" />}
                tint="bg-turquoise/15"
                title="For your clients: recommend a list"
                body={`Pick the lists that match the trip: ${matchText}. Each has a link and a ready-made message to send.`}
                href={`#${anchor[hasRegions ? "region" : groups[0].layer]}`}
                action={hasRegions ? "Choose lists by region" : "Choose from the lists"}
              />
            </div>

            <div id="collections" className="scroll-mt-6 pt-12 md:pt-16">
              <nav data-tour="essentials-kinds" aria-label="Kinds of packing list" className="flex flex-wrap gap-2">
                {groups.map((g) => (
                  <a
                    key={g.layer}
                    href={`#${anchor[g.layer]}`}
                    className="inline-flex min-h-11 items-center gap-2 rounded-pill bg-sunken px-4 font-ui text-[15px] font-semibold text-ink transition-[background-color,scale] duration-120 ease-standard hover:bg-line active:scale-[.97]"
                  >
                    {LAYER_LABEL[g.layer]} <span className="font-normal text-muted tabular-nums">{g.items.length}</span>
                  </a>
                ))}
              </nav>
              {anyLink ? null : <p className="mt-4 max-w-2xl text-[16px] text-muted">The Amazon lists are being prepared. Every guide can be read now; the buttons to share and open each list appear as soon as it is ready.</p>}
            </div>

            {groups.map((g) => (
              <EssentialGroup key={g.layer} layer={g.layer} items={g.items} />
            ))}
          </>
        ) : (
          <EmptyState className="mt-8" icon={<ShoppingBag aria-hidden />} title="No packing lists yet" body="When TravelXM publishes a packing list it appears here." />
        )}
      </EssentialsMotion>
      <Tour name="hub.travel-essentials" />
    </Page>
  );
}

function EssentialGroup({ layer, items }: { layer: Layer; items: Essential[] }) {
  const { title, lead } = LAYER_INTRO[layer];
  const id = anchor[layer];
  return (
    <section aria-labelledby={`${id}-title`} id={id} className="scroll-mt-6 pt-10 first-of-type:pt-8 md:pt-14">
      <h2 id={`${id}-title`} className="xm-title-sm">
        {title}
      </h2>
      <p className="mt-2 max-w-2xl text-[17px] text-muted md:text-[18px]">{lead}</p>
      <ul className="mt-6 grid gap-x-5 gap-y-9 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((e) => (
          <li key={e.id} data-reveal>
            <MediaCard
              href={`/travel-essentials/${e.slug}`}
              title={e.title}
              heading="h3"
              imageKey={e.image_key}
              imageAlt=""
              imageLabel="Cover photo"
              viewTransitionName={`essential-${e.id}`}
              badges={e.amazon_url ? undefined : <Badge className="bg-white text-ink">Coming soon</Badge>}
              meta={productCountLabel(e.productCount)}
              excerpt={e.description}
              footer="Read the guide"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

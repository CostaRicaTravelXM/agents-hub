import Link from "next/link";
import { ArrowRight, CircleSlash, ExternalLink, Info, Luggage } from "lucide-react";
import { Cover } from "@/components/learning/cover";
import { ProductPicture } from "@/components/hub/product-picture";
import { PRIORITIES, PRIORITY_LABEL, PRIORITY_MEANING, normalizeAmazonImageUrl, normalizeAmazonUrl, productCountLabel, type Guide, type Priority, type Product } from "@/lib/hub/essentials";
import { cn } from "@/lib/utils";

/** Where each part of the guide sits on the page, for the "In this guide" links. */
export const guideAnchors = {
  section: (i: number) => `part-${i + 1}`,
  skip: "no-need-to-buy",
  luggage: "before-you-pack",
  note: "good-to-know",
  pairs: "pairs-well-with",
};

const dot: Record<Priority, string> = {
  essential: "bg-ink",
  recommended: "border-2 border-ink",
  optional: "border-2 border-control",
};
const word: Record<Priority, string> = {
  essential: "font-semibold text-ink",
  recommended: "font-medium text-body",
  optional: "font-medium text-muted",
};

/** The priority, said quietly at the end of a product's sentence: a small mark and the word. */
function PriorityMark({ priority }: { priority: Priority }) {
  return (
    <span className={cn("ml-2 inline-flex items-center gap-1.5 text-[15px] whitespace-nowrap", word[priority])}>
      <span aria-hidden className={cn("inline-block size-2.5 rounded-pill", dot[priority])} />
      {PRIORITY_LABEL[priority]}
    </span>
  );
}

/** One product inside the story: its name leads the sentence, and why it matters follows. */
function ProductLine({ product }: { product: Product }) {
  const name = /[.!?]$/.test(product.name) ? product.name : `${product.name}.`;
  // Checked again here, so nothing but an Amazon address can ever become a link or a picture.
  const link = normalizeAmazonUrl(product.amazon_url);
  const picture = normalizeAmazonImageUrl(product.image_url);
  if (link || picture) {
    return (
      <li data-priority={product.priority} className="flex items-start gap-4 text-[17px] leading-[1.6] text-body md:gap-5 md:text-[18px]">
        {picture ? <ProductPicture src={picture} alt={product.name} className="mt-1" /> : null}
        <div className="min-w-0 flex-1">
          <p>
            <strong className="font-semibold text-ink">{name}</strong> {product.why}
            <PriorityMark priority={product.priority} />
          </p>
          {link ? (
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`View on Amazon: ${product.name} (opens in a new tab)`}
              className="mt-1 inline-flex min-h-11 items-center gap-1.5 font-ui text-[16px] font-semibold text-ink underline decoration-control underline-offset-4 transition-colors duration-120 ease-standard hover:decoration-ink"
            >
              View on Amazon
              <ExternalLink aria-hidden className="size-4 shrink-0 stroke-[1.75]" />
            </a>
          ) : null}
        </div>
      </li>
    );
  }
  return (
    <li data-priority={product.priority} className="text-[17px] leading-[1.6] text-body md:text-[18px]">
      <strong className="font-semibold text-ink">{name}</strong> {product.why}
      <PriorityMark priority={product.priority} />
    </li>
  );
}

function PartHeading({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="xm-title-sm scroll-mt-24 text-balance">
      {children}
    </h2>
  );
}

function NoteList({ items, icon }: { items: string[]; icon: React.ReactNode }) {
  return (
    <ul className="mt-5 space-y-4">
      {items.map((item) => (
        <li key={item} className="flex gap-3 text-[17px] leading-[1.55] text-ink md:text-[18px]">
          <span aria-hidden className="mt-0.5 grid size-7 shrink-0 place-items-center text-muted [&_svg]:size-5 [&_svg]:stroke-[1.75]">
            {icon}
          </span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

export type PairLink = { slug: string; title: string; image_key: string | null; productCount: number };

/**
 * A collection written as one continuous guide: the place, then the products in
 * the order a traveler meets them, then what not to buy, what to know about
 * luggage, and where to go next. No product gets a card of its own.
 */
export function EssentialGuide({ guide, pairs }: { guide: Guide; pairs: PairLink[] }) {
  const [opening, ...rest] = guide.setting;
  const used = PRIORITIES.filter((p) => guide.sections.some((s) => s.products.some((x) => x.priority === p)));
  return (
    <div>
      {opening ? <p className="text-[20px] leading-[1.45] font-medium tracking-[-0.01em] text-pretty text-ink md:text-[24px] md:leading-[1.4]">{opening}</p> : null}
      {rest.map((paragraph) => (
        <p key={paragraph} className="mt-5 text-[17px] leading-[1.6] text-body md:text-[18px]">
          {paragraph}
        </p>
      ))}

      {used.length ? (
        <p className="mt-8 border-y border-line py-5 text-[16px] leading-[1.6] text-body">
          <span className="font-semibold text-ink">How to read this list.</span> Every item is marked{" "}
          {used.map((p, i) => (
            <span key={p}>
              {i > 0 ? (i === used.length - 1 ? " or " : ", ") : ""}
              <span className="font-semibold text-ink">{PRIORITY_LABEL[p]}</span> ({PRIORITY_MEANING[p]})
            </span>
          ))}
          . Nothing here has to be bought.
        </p>
      ) : null}

      {guide.sections.map((section, i) => (
        <section data-reveal key={`${section.heading}-${i}`} className="mt-12 md:mt-16">
          <PartHeading id={guideAnchors.section(i)}>{section.heading}</PartHeading>
          {section.body ? <p className="mt-4 text-[17px] leading-[1.6] text-body md:text-[18px]">{section.body}</p> : null}
          {section.products.length ? (
            <ul className="mt-5 space-y-4 md:space-y-5">
              {section.products.map((product) => (
                <ProductLine key={product.name} product={product} />
              ))}
            </ul>
          ) : null}
        </section>
      ))}

      {guide.skip.length ? (
        <section data-reveal className="mt-12 rounded-lg bg-sunken p-6 md:mt-16 md:p-8">
          <PartHeading id={guideAnchors.skip}>You do not need to buy</PartHeading>
          <p className="mt-3 text-[16px] leading-[1.55] text-muted">Leave these off the shopping list.</p>
          <NoteList items={guide.skip} icon={<CircleSlash />} />
        </section>
      ) : null}

      {guide.luggage.length ? (
        <section data-reveal className="mt-12 md:mt-16">
          <PartHeading id={guideAnchors.luggage}>Before you pack the suitcase</PartHeading>
          <NoteList items={guide.luggage} icon={<Luggage />} />
        </section>
      ) : null}

      {guide.note ? (
        <section data-reveal className="mt-12 md:mt-16">
          <PartHeading id={guideAnchors.note}>Good to know</PartHeading>
          <div className="mt-5 flex gap-4">
            <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-md bg-toucan/30 text-ink">
              <Info className="size-5 stroke-[1.75]" />
            </span>
            <p className="text-[18px] leading-[1.5] font-medium text-pretty text-ink md:text-[20px]">{guide.note}</p>
          </div>
        </section>
      ) : null}

      {pairs.length ? (
        <section data-reveal className="mt-12 md:mt-16">
          <PartHeading id={guideAnchors.pairs}>Pairs well with</PartHeading>
          <p className="mt-3 text-[16px] leading-[1.55] text-muted">Each product is in one list only, so these add to this one without repeating it.</p>
          <ul className="mt-5 divide-y divide-line border-y border-line">
            {pairs.map((pair) => (
              <li key={pair.slug}>
                <Link href={`/travel-essentials/${pair.slug}`} className="group flex min-h-[88px] items-center gap-4 py-3">
                  <span className="relative block h-16 w-24 shrink-0 overflow-hidden rounded-md bg-sunken">
                    <Cover imageKey={pair.image_key} alt="" label="" sizes="96px" zoomOnHover />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-ui text-[17px] leading-snug font-semibold text-ink md:text-[18px]">{pair.title}</span>
                    <span className="mt-0.5 block text-[15px] text-muted">{productCountLabel(pair.productCount)}</span>
                  </span>
                  <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-pill bg-ink text-white transition-[translate] duration-200 ease-standard group-hover:translate-x-0.5">
                    <ArrowRight className="size-5 stroke-[2]" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/**
 * The one sentence about commission that Home, each offer and the quote form
 * show. Pure, so the pages and the tests share the rules.
 *
 * The sentence only ever repeats what the published commission FAQ says:
 *   - no published commission FAQ, no sentence at all;
 *   - a percentage appears only when that FAQ's answer states it.
 * To change the sentence, staff edit the FAQ: there is no separate wording to keep in step.
 */

export type CommissionFaq = { id: string; question: string; answer: string };
export type CommissionLine = { text: string; href: string; linkLabel: string };

export const COMMISSION_LINK_LABEL = "How commission works";

const PERCENT = /\d{1,3}(?:[.,]\d+)?\s?%/g;
const figures = (text: string) => (text.match(PERCENT) ?? []).map((p) => p.replace(/\s/g, "").replace(",", "."));

/** The percentage the FAQ's answer states ("15%"), or null when it states none or more than one. */
export function commissionPercent(answer: string): string | null {
  const found = [...new Set(figures(answer))];
  return found.length === 1 ? found[0] : null;
}

/**
 * The FAQ the sentence leans on, from the published FAQs in the order advisors
 * read them: the first about commission that states a percentage, or failing
 * that the first about commission.
 */
export function pickCommissionFaq(published: CommissionFaq[]): CommissionFaq | null {
  const about = published.filter((f) => /commission/i.test(f.question));
  return about.find((f) => commissionPercent(f.answer)) ?? about[0] ?? null;
}

/** The standard sentence, built from the FAQ. */
export function standardCommissionSentence(faq: CommissionFaq): string {
  const pct = commissionPercent(faq.answer);
  return pct ? `You earn a ${pct} commission on the trips you sell with TravelXM.` : "You earn commission on the trips you sell with TravelXM.";
}

/** Where the link under the sentence goes: the FAQs page with that question open. */
export function commissionFaqHref(faq: CommissionFaq): string {
  return `/faqs?open=${faq.id}#faq-${faq.id}`;
}

/** What to show, or null: no published commission FAQ means no sentence anywhere. */
export function commissionLine(faq: CommissionFaq | null): CommissionLine | null {
  if (!faq) return null;
  return { text: standardCommissionSentence(faq), href: commissionFaqHref(faq), linkLabel: COMMISSION_LINK_LABEL };
}

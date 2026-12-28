/**
 * The cancellation policy advisors can open from a quote. Pure, so the pages
 * and the tests share the rule.
 *
 * The text is never kept here: it is the answer of the published FAQ whose
 * question is "What is the cancellation policy?". Staff change the policy by
 * editing that FAQ. No such published FAQ, no link anywhere.
 */

export const CANCELLATION_POLICY_QUESTION = "What is the cancellation policy?";
export const CANCELLATION_POLICY_TITLE = "Cancellation policy";

export type PolicyFaq = { id: string; question: string; answer: string };
export type CancellationPolicy = { question: string; answer: string; faqsHref: string };

/** A question as typed, without capitals, extra spaces or the closing punctuation. */
const plain = (question: string) =>
  question
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[\s?.!¿¡]+$/g, "");

/** True for "What is the cancellation policy?" however it was capitalised, spaced or punctuated. */
export function isCancellationPolicyQuestion(question: string): boolean {
  return plain(question) === plain(CANCELLATION_POLICY_QUESTION);
}

/** From the published FAQs, in the order advisors read them: the policy, or null when it is missing or empty. */
export function pickCancellationPolicy(published: PolicyFaq[]): CancellationPolicy | null {
  const faq = published.find((f) => isCancellationPolicyQuestion(f.question) && f.answer.trim());
  return faq ? { question: faq.question.trim(), answer: faq.answer, faqsHref: "/faqs" } : null;
}

import { describe, expect, it } from "vitest";
import { CANCELLATION_POLICY_QUESTION, isCancellationPolicyQuestion, pickCancellationPolicy } from "@/lib/hub/cancellation-policy";

const policy = { id: "p", question: CANCELLATION_POLICY_QUESTION, answer: "It depends.\n\n- 90 days or more: full refund" };
const terms = { id: "t", question: "Where can I find the terms and conditions?", answer: "The PDF includes the cancellation policy." };

describe("the cancellation policy pop-up", () => {
  it("recognises the question however it was typed", () => {
    for (const q of ["What is the cancellation policy?", "  what is the  Cancellation Policy ", "WHAT IS THE CANCELLATION POLICY??", "What is the cancellation policy."]) expect(isCancellationPolicyQuestion(q)).toBe(true);
    for (const q of ["", "What is the cancellation policy for groups?", "Cancellation policy", terms.question]) expect(isCancellationPolicyQuestion(q)).toBe(false);
  });

  it("takes its words from that FAQ and nothing else", () => {
    expect(pickCancellationPolicy([terms, policy])).toEqual({ question: CANCELLATION_POLICY_QUESTION, answer: policy.answer, faqsHref: "/faqs" });
    // Editing the FAQ is all it takes to change the pop-up.
    expect(pickCancellationPolicy([{ ...policy, answer: "New terms." }])?.answer).toBe("New terms.");
  });

  it("no such published FAQ, or an empty answer, means no link", () => {
    expect(pickCancellationPolicy([])).toBeNull();
    expect(pickCancellationPolicy([terms])).toBeNull();
    expect(pickCancellationPolicy([{ ...policy, answer: "   " }])).toBeNull();
  });

  it("the first one in reading order wins when the question was published twice", () => {
    expect(pickCancellationPolicy([{ ...policy, answer: "First." }, { ...policy, id: "p2", answer: "Second." }])?.answer).toBe("First.");
  });
});

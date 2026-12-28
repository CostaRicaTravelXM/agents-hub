import { describe, expect, it } from "vitest";
import { stageNeeds } from "@/lib/hub/quote-timeline";
import { fillReply, savedReplySchema } from "@/lib/hub/saved-replies";

describe("saved replies", () => {
  const body = "Hi [Advisor’s first name], we are working on [Trip name].";
  it("fills in the names, however they were typed", () => {
    expect(fillReply(body, { firstName: "Ana", tripName: "Arenal for $4" })).toBe("Hi Ana, we are working on Arenal for $4.");
    expect(fillReply("[ advisor's FIRST name ] / [trip name]", { firstName: "Ana", tripName: "Osa" })).toBe("Ana / Osa");
    expect(fillReply("Thank you, [Advisor’s first name]!", { firstName: "Ana", tripName: null })).toBe("Thank you, Ana!");
  });
  it("never leaves the brackets when a name is missing", () => {
    expect(fillReply(body, { firstName: null, tripName: " " })).toBe("Hi there, we are working on your trip.");
    expect(fillReply("Thank you, [Advisor’s first name]!", { firstName: "", tripName: null })).toBe("Thank you!");
  });
  it("refuses brackets the Hub cannot fill in", () => {
    expect(savedReplySchema.safeParse({ title: "Hello", body }).success).toBe(true);
    for (const wrong of ["Hi [name]", "Hi [Trip name", "", "a".repeat(3001)]) expect(savedReplySchema.safeParse({ title: "Hello", body: wrong }).success).toBe(false);
  });
});

describe("what a stage asks for", () => {
  it("asks only where something is missing", () => {
    expect(stageNeeds("request", "quoted", false)).toBe("quote");
    expect(stageNeeds("renegotiating", "quoted", true)).toBe("quote");
    expect(stageNeeds("accepted", "deposit_paid", true)).toBe("deposit");
    expect(stageNeeds("deposit_paid", "booked", true)).toBe("booking");
    expect(stageNeeds("accepted", "quoted", true)).toBe("acceptance");
  });
  it("lets every other move through", () => {
    expect(stageNeeds("quoting", "quoted", false)).toBe("quote");
    expect(stageNeeds("quoting", "request", false)).toBeNull();
    expect(stageNeeds("request", "renegotiating", false)).toBeNull();
    expect(stageNeeds("quoted", "accepted", true)).toBeNull();
    expect(stageNeeds("booked", "completed", true)).toBeNull();
  });
});

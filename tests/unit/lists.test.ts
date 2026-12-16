import { describe, expect, it } from "vitest";
import { PAGE_SIZE, pageFrom, pageRange, searchTerm } from "@/components/ui/pagination";
import { QUOTE_STEPS, stepsDone, whoseTurn } from "@/components/quotes/quote-steps";
import { QUOTE_STATUSES } from "@/lib/hub/quote-stages";
import { UPLOAD_RULES, isUploadKey, uploadDestination } from "@/lib/media";

describe("paging a list", () => {
  it("reads the page from the address and never goes below 1", () => {
    expect(pageFrom("3")).toBe(3);
    expect(pageFrom(["4", "9"])).toBe(4);
    for (const bad of [undefined, "", "0", "-2", "1.5", "abc", "1e99"]) expect(pageFrom(bad)).toBe(1);
  });

  it("turns a page into the first and last row", () => {
    expect(pageRange(1)).toEqual([0, PAGE_SIZE - 1]);
    expect(pageRange(3)).toEqual([PAGE_SIZE * 2, PAGE_SIZE * 3 - 1]);
    expect(pageRange(2, 10)).toEqual([10, 19]);
  });

  it("makes a typed search safe to put in a filter", () => {
    expect(searchTerm("  Miller   family ")).toBe("Miller family");
    // Characters that would end or extend the filter are dropped.
    expect(searchTerm("a,b(c)%d*e\\f\"g")).toBe("a b c d e f g");
    expect(searchTerm("x".repeat(200))).toHaveLength(80);
    expect(searchTerm(undefined)).toBe("");
  });
});

describe("the advisor's five steps", () => {
  it("covers every stage", () => {
    for (const s of QUOTE_STATUSES) {
      const done = stepsDone(s);
      if (done !== null) expect(done).toBeGreaterThanOrEqual(1);
      if (done !== null) expect(done).toBeLessThanOrEqual(QUOTE_STEPS.length);
    }
    expect(stepsDone("request")).toBe(1);
    expect(stepsDone("renegotiating")).toBe(1);
    expect(stepsDone("quoted")).toBe(2);
    expect(stepsDone("accepted")).toBe(3);
    expect(stepsDone("deposit_paid")).toBe(4);
    expect(stepsDone("booked")).toBe(5);
    expect(stepsDone("cancelled")).toBeNull();
    expect(stepsDone("lost")).toBeNull();
  });

  it("says it is the advisor's turn only when there is a quote to answer", () => {
    expect(QUOTE_STATUSES.filter((s) => whoseTurn(s) === "you")).toEqual(["quoted"]);
    expect(whoseTurn("request")).toBe("travelxm");
    expect(whoseTurn("booked")).toBe("done");
  });
});

describe("a quote uploaded as a PDF", () => {
  it("goes to the private bucket, under quotes/, and only as a PDF", () => {
    expect(UPLOAD_RULES.quote.bucket).toBe("private");
    expect(UPLOAD_RULES.quote.types).toEqual(["application/pdf"]);
    const { bucket, key } = uploadDestination("quote", "Miller Family Quote.pdf", "q1033", "0a1b2c3d");
    expect(bucket).toBe("private");
    expect(key).toBe("quotes/q1033/0a1b2c3d-miller-family-quote.pdf");
    expect(isUploadKey("quote", key)).toBe(true);
  });

  it("refuses a key from another folder", () => {
    expect(isUploadKey("quote", "documents/offers/0a1b2c3d-flyer.pdf")).toBe(false);
    expect(isUploadKey("quote", "quotes/../videos/0a1b2c3d-x.mp4")).toBe(false);
  });
});

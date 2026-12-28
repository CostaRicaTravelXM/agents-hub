import { describe, expect, it } from "vitest";
import { readPayload, renderNotificationHtml, renderNotificationText } from "@/lib/hub/email-templates";
import { colleagueEmail } from "@/lib/hub/quote-colleagues";

const payload = readPayload({
  heading: "Your quote is ready",
  href: "/quotes/7",
  items: [
    { title: "Message from TravelXM", body: "First <b>line</b>\nsecond" },
    { title: "Your quote is ready", body: "Open it to see the details, accept it or ask for changes." },
    { title: "", body: "no title" },
    "not an item",
  ],
});
const options = { appUrl: "https://hub.test", kind: "quote" as const };

describe("one email with several things in it", () => {
  it("shows them in order and escapes what was typed", () => {
    expect(payload.items).toHaveLength(2);
    const html = renderNotificationHtml(payload, options);
    expect(html).toContain("First &lt;b&gt;line&lt;/b&gt;<br />second");
    expect(html.indexOf("Message from TravelXM")).toBeLessThan(html.indexOf("Open it to see the details, accept it"));
    expect(renderNotificationText(payload, options)).toContain("Message from TravelXM\nFirst <b>line</b>\nsecond");
  });
  it("leaves an email about one thing as it was", () => {
    expect(readPayload({ heading: "Hello", body: "One" })).not.toHaveProperty("items");
  });
  it("tells a person in copy the same news in their words", () => {
    const copy = colleagueEmail(payload, { name: null, advisorName: "Ana Ruiz", addedByStaff: true, quoteReady: true, days: 5 }).payload;
    expect(copy.items?.[1]).toEqual({ title: "The quote is ready", body: "Open it to see the details." });
  });
});

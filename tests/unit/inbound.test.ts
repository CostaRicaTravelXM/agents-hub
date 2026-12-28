import { describe, expect, it } from "vitest";
import { newText, numbersIn, parseInbound } from "@/lib/hub/inbound-parse";

const MARK = "0f8fad5b-d9cb-469f-a165-70867728950e";
const email = (headers: string[], body = "Hello", type = "text/plain; charset=utf-8") => ["Received: from x by mx.zohomail.com", ...headers, "MIME-Version: 1.0", `Content-Type: ${type}`, "", body].join("\r\n");
const from = "From: Sarah Mitchell <Sarah@Agency.test>";

describe("the text the person wrote now", () => {
  it.each([
    ["Gmail", "Yes, that works.\n\nOn Mon, Dec 28, 2026 at 9:00 AM TravelXM Agents Hub <hub@travelxm.test> wrote:\n\n> Your quote is ready\n> Open it", "Yes, that works."],
    ["Gmail, broken over two lines", "Yes.\n\nOn Mon, Dec 28, 2026 at 9:00 AM TravelXM Agents Hub <\nhub@travelxm.test> wrote:\n\n> Your quote", "Yes."],
    ["an iPhone, without quote marks", "Perfect\n\nSent from my iPhone\n\nOn Dec 28, 2026, at 9:00 AM, TravelXM <hub@travelxm.test> wrote:\n\nYour quote is ready", "Perfect"],
    ["Outlook", "Please add a hotel night.\n\n________________________________\nFrom: TravelXM Agents Hub <hub@travelxm.test>\nSent: Monday, December 28, 2026 9:00 AM\nTo: Sarah\nSubject: Booking-0971\n\nYour quote is ready", "Please add a hotel night."],
    ["Spanish", "Gracias, seguimos.\n\nEl lun, 28 dic 2026 a las 9:00, TravelXM (<hub@travelxm.test>) escribió:\n\n> Su cotización", "Gracias, seguimos."],
    ["a marked signature", "Thank you\n-- \nSarah Mitchell\nSunlit Travel", "Thank you"],
  ])("%s", (_name, full, expected) => expect(newText(full)).toBe(expected));

  it("keeps answers written between the quoted lines", () => {
    expect(newText("See below\n\nOn Mon, TravelXM <a@b.c> wrote:\n> How many rooms?\nTwo rooms.\n> Which dates?\nMay 3 to 9.")).toBe("See below\n\nTwo rooms.\nMay 3 to 9.");
  });
  it("leaves ordinary sentences alone", () => {
    const text = "On Monday we fly to Liberia.\nFrom: the airport we need a transfer.\nMy client wrote a long list.";
    expect(newText(text)).toBe(text);
  });
  it("is quick on a long hostile text", () => {
    const began = Date.now();
    newText("On " + "a \n".repeat(60_000));
    newText("From: " + "x\nFrom: ".repeat(30_000));
    expect(Date.now() - began).toBeLessThan(2_000);
  });
});

describe("numbers in a subject", () => {
  it("finds the request and the Booking number", () => {
    expect(numbersIn("Re: Request #1692 · Johnson family")).toMatchObject({ requests: [1692] });
    expect(numbersIn("RE: Booking-0971 · Johnson family").bookings).toContain("Booking-0971");
  });
  it("does not take a longer number for a shorter one", () => expect(numbersIn("Request #16920").requests).toEqual([16920]));
});

describe("reading one email", () => {
  it("knows who wrote, and the thread it answers", async () => {
    const mail = await parseInbound(email([from, "Subject: Re: Booking-0971 =?utf-8?Q?=C2=B7?= Johnson", "Message-ID: <a1@agency.test>", `In-Reply-To: <hub-outbox-7@hub.test>`, `References: <hub-thread-${MARK}@hub.test> <hub-outbox-7@hub.test>`]));
    expect(mail).toMatchObject({ fromEmail: "sarah@agency.test", fromName: "Sarah Mitchell", subject: "Re: Booking-0971 · Johnson", messageId: "<a1@agency.test>", marks: [MARK], automatic: false, bulk: false, forged: false, body: "Hello" });
  });
  it("turns an email with only HTML into text", async () => {
    const mail = await parseInbound(email([from], "<style>p{color:red}</style><p>Two rooms,&nbsp;please &amp; thank you.</p><div>On Mon, TravelXM &lt;a@b.c&gt; wrote:</div><blockquote>Your quote</blockquote>", "text/html; charset=utf-8"));
    expect(mail.body).toBe("Two rooms, please & thank you.");
  });
  it.each([
    ["an out of office answer", ["Auto-Submitted: auto-replied"], "automatic"],
    ["one known only by its subject", ["Subject: Automatic reply: Booking-0971"], "automatic"],
    ["a newsletter", ["List-Unsubscribe: <mailto:x@y.z>"], "bulk"],
    ["a false sender", ["Authentication-Results: mx.zohomail.com; dkim=none; spf=fail; dmarc=fail"], "forged"],
  ])("recognises %s", async (_name, headers, flag) => expect(await parseInbound(email([from, ...headers]))).toMatchObject({ [flag]: true }));
  it("trusts only the check our own mail server wrote, which comes first", async () => {
    const mail = await parseInbound(email(["Authentication-Results: mx.zohomail.com; dmarc=fail", from, "Authentication-Results: mx.zohomail.com; dmarc=pass"]));
    expect(mail.forged).toBe(true);
  });
  it("keeps files, leaves out logos and anything that runs", async () => {
    const part = (head: string, bytes: number) => `--b\r\n${head}\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.alloc(bytes, 1).toString("base64")}\r\n`;
    const body = [
      "--b\r\nContent-Type: text/plain\r\n\r\nMy passport\r\n",
      part('Content-Type: application/pdf; name="passport.pdf"\r\nContent-Disposition: attachment; filename="../passport.pdf"', 100),
      part('Content-Type: image/png; name="logo.png"\r\nContent-Disposition: inline; filename="logo.png"', 500),
      part('Content-Type: image/png; name="screenshot.png"\r\nContent-Disposition: inline; filename="screenshot.png"', 60_000),
      part('Content-Type: application/octet-stream; name="run.exe"\r\nContent-Disposition: attachment; filename="run.exe"', 10),
      "--b--",
    ].join("");
    const mail = await parseInbound(email([from], body, 'multipart/mixed; boundary="b"'));
    expect(mail.files.map((f) => [f.name, f.size])).toEqual([[".. passport.pdf", 100], ["screenshot.png", 60_000]]);
    expect(mail.body).toBe("My passport\n\n[Not copied to the Hub: run.exe]");
  });
});

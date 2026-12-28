import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { CANCELLATION_POLICY_QUESTION, isCancellationPolicyQuestion } from "../../lib/hub/cancellation-policy";
import { parseAnswer } from "../../lib/hub/faqs";
import { adminClient, userClient } from "./admin-client";
import { PASSWORD, costaRicaDay, signIn } from "./helpers";

/**
 * The advisor's quote page: the three actions share one row (stacked on a
 * phone), and the cancellation policy opens in a pop-up whose words are the
 * published FAQ "What is the cancellation policy?".
 *
 * The request is made for the demo advisor and removed at the end. The FAQ is
 * put back exactly as it was found (or removed, when this file had to add it).
 */
test.describe.configure({ mode: "serial" });

const ADVISOR = "agent@travelxm.test";
const TAG = `POL ${Date.now().toString(36)}`;
const db = adminClient();
/** Set to a folder to keep pictures of what was checked. */
const SHOTS = process.env.POLICY_SHOTS ?? "";
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

type Faq = { id: string; question: string; answer: string; status: string };
const state: { quote?: number; faq?: Faq; added?: boolean } = {};

async function as(browser: Browser, width = 1280): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" })).newPage();
  await signIn(page, ADVISOR);
  return page;
}
const actions = (page: Page) => page.locator("[data-quote-actions]");
const footerLink = (page: Page) => page.locator("[data-quote-policy]").getByRole("button", { name: "Cancellation policy" });
const policyDialog = (page: Page) => page.getByRole("dialog", { name: "Cancellation policy" });
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
/** What the pop-up must read: every paragraph and list item of the answer, as the FAQs page shows them. */
const pieces = (answer: string) => parseAnswer(answer).flatMap((b) => (b.type === "paragraph" ? [b.content] : b.items).map((parts) => squash(parts.map((p) => p.text).join(""))));
async function expectPolicyText(dialog: Locator, answer: string) {
  const shown = squash(await dialog.locator("[data-cancellation-policy]").innerText());
  const want = pieces(answer);
  expect(want.length, "the answer has something to show").toBeGreaterThan(0);
  for (const piece of want) expect(shown, "the pop-up shows the FAQ's answer").toContain(piece);
}
const box = async (l: Locator) => (await l.boundingBox())!;

test.beforeAll(async () => {
  // The policy FAQ as it is now. A database without it gets one for this file only.
  const { data: rows, error } = await db.from("hub_faqs").select("id, question, answer, status").ilike("question", "%cancellation policy%");
  if (error) throw new Error(`Could not read the FAQs: ${error.message}`);
  const found = (rows ?? []).filter((f) => isCancellationPolicyQuestion(f.question));
  const published = found.find((f) => f.status === "published") ?? found[0];
  if (published) state.faq = published;
  else {
    const { data: cat } = await db.from("hub_faq_categories").select("id").order("sort_order").limit(1).single();
    const { data: made, error: failed } = await db
      .from("hub_faqs")
      .insert({ category_id: cat!.id, question: CANCELLATION_POLICY_QUESTION, answer: "It depends on how many days before departure.\n\n- 90 days or more: full refund minus fees", status: "published", sort_order: 999 })
      .select("id, question, answer, status")
      .single();
    if (failed || !made) throw new Error(`Could not add the policy FAQ: ${failed?.message}`);
    state.faq = made;
    state.added = true;
  }
  if (state.faq!.status !== "published") await db.from("hub_faqs").update({ status: "published" }).eq("id", state.faq!.id);

  // A request with a quote to answer: Accept, Request changes and Cancel all show.
  const advisor = await userClient(ADVISOR, PASSWORD);
  const { data, error: refused } = await advisor.rpc("create_hub_quote", { p: { title: `${TAG} Policy trip`, adults: 2 }, p_client_key: randomUUID() });
  if (refused) throw new Error(`Could not create the request: ${refused.message}`);
  state.quote = (data as { id: number }).id;
  const proposal = await db.from("hub_quote_proposals").insert({ quote_id: state.quote, version: 1, provider: "link", url: "https://example.com/quote", valid_until: costaRicaDay(20) });
  if (proposal.error) throw new Error(`Could not add the quote: ${proposal.error.message}`);
  const quoted = await db.from("hub_quote_requests").update({ status: "quoted", staff_unread: false, first_answered_at: new Date().toISOString() }).eq("id", state.quote);
  if (quoted.error) throw new Error(`Could not mark it quoted: ${quoted.error.message}`);
});

test.afterAll(async () => {
  if (state.faq) {
    if (state.added) await db.from("hub_faqs").delete().eq("id", state.faq.id);
    else await db.from("hub_faqs").update({ answer: state.faq.answer, status: state.faq.status }).eq("id", state.faq.id);
  }
  if (state.quote) {
    for (const href of [`/quotes/${state.quote}`, `/admin/quotes/${state.quote}`]) {
      await db.from("hub_email_outbox").delete().eq("payload->>href", href);
      await db.from("hub_notifications").delete().eq("href", href);
    }
    await db.from("hub_quote_requests").delete().eq("id", state.quote);
  }
  const { count } = await db.from("hub_quote_requests").select("id", { count: "exact", head: true }).like("title", `${TAG}%`);
  expect(count, "nothing made by this file is left").toBe(0);
});

// A laptop, where the quote sits beside the request; a large screen; and a tablet, where it has the full width.
for (const width of [1280, 1440, 820]) test(`Accept, Request changes and Cancel share one row, and Cancel is quiet but easy to see (${width}px)`, async ({ browser }) => {
  const page = await as(browser, width);
  await page.goto(`/quotes/${state.quote}`);
  const row = actions(page);
  const accept = row.getByRole("button", { name: "Accept quote" });
  const changes = row.getByRole("button", { name: "Request changes" });
  const cancel = row.getByRole("button", { name: "Cancel request" });
  await expect(cancel).toBeVisible();

  const [a, c, x] = [await box(accept), await box(changes), await box(cancel)];
  const rowBox = await box(row);
  expect(x.x + x.width, "inside the card").toBeLessThanOrEqual(rowBox.x + rowBox.width + 1);
  // One row: the same top and the same height, left to right.
  for (const b of [c, x]) {
    expect(Math.abs(b.y - a.y), "same row").toBeLessThanOrEqual(1);
    expect(Math.abs(b.height - a.height), "same height").toBeLessThanOrEqual(1);
  }
  expect(a.x).toBeLessThan(c.x);
  expect(c.x + c.width).toBeLessThanOrEqual(x.x);
  expect(x.height).toBeGreaterThanOrEqual(48);

  // Quiet: a white button with a border and dark words, never a filled red one. Not the primary action either.
  const look = await cancel.evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, border: s.borderTopWidth, color: s.color, font: parseFloat(s.fontSize) };
  });
  expect(look.bg).toBe("rgb(255, 255, 255)");
  expect(look.border).toBe("1px");
  expect(look.font).toBeGreaterThanOrEqual(15);
  expect(look.bg).not.toBe(await accept.evaluate((el) => getComputedStyle(el).backgroundColor));
  await row.scrollIntoViewIfNeeded();
  await shot(page, `row-${width}`);
  await page.context().close();
});

test("on a phone the actions stack, each the full width", async ({ browser }) => {
  const page = await as(browser, 375);
  await page.goto(`/quotes/${state.quote}`);
  const row = actions(page);
  await expect(row.getByRole("button", { name: "Cancel request" })).toBeVisible();
  const rowBox = await box(row);
  const boxes = [];
  for (const name of ["Accept quote", "Request changes", "Cancel request"]) boxes.push(await box(row.getByRole("button", { name })));
  for (const b of boxes) {
    expect(Math.abs(b.x - rowBox.x), "starts at the left edge").toBeLessThanOrEqual(1);
    expect(Math.abs(b.width - rowBox.width), "full width").toBeLessThanOrEqual(1);
  }
  expect(boxes[0].y + boxes[0].height).toBeLessThanOrEqual(boxes[1].y);
  expect(boxes[1].y + boxes[1].height).toBeLessThanOrEqual(boxes[2].y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "no sideways scroll").toBeLessThanOrEqual(0);

  // The policy pop-up fits the phone too.
  await footerLink(page).click();
  const dialog = policyDialog(page);
  await expect(dialog).toBeVisible();
  const d = await box(dialog);
  expect(d.x).toBeGreaterThanOrEqual(0);
  expect(d.x + d.width).toBeLessThanOrEqual(375);
  await expectPolicyText(dialog, state.faq!.answer);
  await shot(page, "policy-phone");
  await page.keyboard.press("Escape");
  await row.scrollIntoViewIfNeeded();
  await shot(page, "row-phone");
  await page.context().close();
});

test("the link at the bottom of the quote pages opens the policy, word for word from the FAQ", async ({ browser }) => {
  const page = await as(browser);
  for (const path of [`/quotes/${state.quote}`, "/quotes", "/quotes/new"]) {
    await page.goto(path);
    await footerLink(page).click();
    const dialog = policyDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(state.faq!.question)).toBeVisible();
    await expectPolicyText(dialog, state.faq!.answer);
    await expect(dialog.getByRole("link", { name: "Read all FAQs" })).toHaveAttribute("href", "/faqs");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
  // "Read all FAQs" really goes there.
  await page.goto(`/quotes/${state.quote}`);
  await footerLink(page).click();
  await policyDialog(page).getByRole("link", { name: "Read all FAQs" }).click();
  await expect(page).toHaveURL(/\/faqs$/);
  await expect(page.getByRole("heading", { level: 1, name: "FAQs" })).toBeVisible();
  await page.context().close();
});

test("the cancel dialog offers the policy and keeps what was filled in", async ({ browser }) => {
  const page = await as(browser);
  await page.goto(`/quotes/${state.quote}`);
  await actions(page).getByRole("button", { name: "Cancel request" }).click();
  const cancel = page.getByRole("dialog", { name: "Cancel this request?" });
  const reason = cancel.getByRole("radio").first();
  await reason.check();
  await cancel.getByRole("textbox").fill("They may come back in June.");

  const link = cancel.getByRole("button", { name: "See our cancellation policy" });
  await expect(link).toBeVisible();
  expect(parseFloat(await link.evaluate((el) => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(15);
  await link.click();
  const policy = policyDialog(page);
  await expect(policy).toBeVisible();
  await expectPolicyText(policy, state.faq!.answer);
  await expect(policy.getByRole("link", { name: "Read all FAQs" })).toBeVisible();
  await shot(page, "policy-over-cancel");

  // Closing the policy comes back to the cancel dialog, as it was left.
  await policy.getByRole("button", { name: "Close" }).click();
  await expect(policy).toBeHidden();
  await expect(cancel).toBeVisible();
  await expect(reason).toBeChecked();
  await expect(cancel.getByRole("textbox")).toHaveValue("They may come back in June.");
  await shot(page, "cancel-dialog");

  // Nothing was cancelled by reading the policy.
  await cancel.getByRole("button", { name: "Keep it open" }).click();
  await expect(cancel).toBeHidden();
  expect((await db.from("hub_quote_requests").select("status").eq("id", state.quote!).single()).data?.status).toBe("quoted");
  await page.context().close();
});

test("editing the FAQ changes the pop-up, and without a published FAQ there is no link", async ({ browser }) => {
  const page = await as(browser);
  const edited = `Edited for ${TAG}: every cancellation is looked at case by case.\n\n- 60 days or more: full refund\n- Under 60 days: ask our team`;
  expect((await db.from("hub_faqs").update({ answer: edited }).eq("id", state.faq!.id)).error).toBeNull();
  try {
    await page.goto(`/quotes/${state.quote}`);
    await footerLink(page).click();
    const dialog = policyDialog(page);
    await expectPolicyText(dialog, edited);
    await expect(dialog.getByRole("listitem")).toHaveCount(2);
    await expect(dialog).not.toContainText(pieces(state.faq!.answer)[0]);
    await page.keyboard.press("Escape");

    // Unpublished: the link goes away everywhere, and so does the one in the cancel dialog.
    expect((await db.from("hub_faqs").update({ status: "draft" }).eq("id", state.faq!.id)).error).toBeNull();
    for (const path of ["/quotes", "/quotes/new", `/quotes/${state.quote}`]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator("[data-quote-policy]")).toHaveCount(0);
      await expect(page.getByRole("button", { name: /cancellation policy/i })).toHaveCount(0);
    }
    await actions(page).getByRole("button", { name: "Cancel request" }).click();
    const cancel = page.getByRole("dialog", { name: "Cancel this request?" });
    await expect(cancel.getByRole("radio").first()).toBeVisible();
    await expect(cancel.getByRole("button", { name: /cancellation policy/i })).toHaveCount(0);
  } finally {
    await db.from("hub_faqs").update({ answer: state.faq!.answer, status: "published" }).eq("id", state.faq!.id);
  }
  await page.context().close();
});

import path from "node:path";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { commissionLine, pickCommissionFaq } from "../../lib/hub/commission";
import { adminClient } from "./admin-client";
import { createTestCourse, type TestCourse } from "./course-fixture";
import { PASSWORD, costaRicaDay, firstMasterclass, openRow, signIn, uniqueEmail, openFold } from "./helpers";
import { clearHome, restoreHome, sidewaysOverflow, snapshotHome, type HomeRow } from "./home-settings";

/**
 * Phase B, the selling pieces: Home leads with quotes, the commission sentence,
 * offers that carry what an advisor needs to pitch, the next step after a
 * masterclass, and the new facts on FAM trips.
 *
 * Everything here is made by this file and removed at the end: its own advisors,
 * offer, FAM trips, course and requests. Home settings are put back as found.
 * No Zoho form is loaded: the test trips use a plain link, not a Zoho form.
 */
test.describe.configure({ mode: "serial" });

const SHOTS = process.env.E2E_SHOTS ?? "C:/Users/Keiron/AppData/Local/Temp/claude/s/347783345050/scratchpad/phase-b2";
const shot = (name: string) => path.join(SHOTS, name);
const ADMIN = "admin@travelxm.test";
const stamp = `${Date.now()}`;
const db = adminClient();

const users: string[] = [];
const offers: string[] = [];
const trips: string[] = [];
let course: TestCourse | null = null;
let found: HomeRow;
/** What the sentence must read, worked out from the published FAQs with the Hub's own rule. Null: no sentence. */
let commission: ReturnType<typeof commissionLine>;

const must = <T>(r: { data: T; error: unknown }, what: string): NonNullable<T> => {
  if (r.error || r.data == null) throw new Error(`${what}: ${JSON.stringify(r.error)}`);
  return r.data;
};

/** An advisor with a completed profile who has already seen the welcome screen. */
async function createAdvisor(name: string) {
  const email = uniqueEmail("selling");
  const [first, ...rest] = name.split(" ");
  const { data, error } = await db.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { first_name: first, last_name: rest.join(" "), company: "Selling Test Travel", hub_signup: "true" },
  });
  if (error) throw error;
  const id = data.user!.id;
  users.push(id);
  must(await db.from("agent_verifications").upsert({ user_id: id, status: "approved", answers: { company: "Selling Test Travel" }, reviewed_at: new Date().toISOString() }).select("user_id"), "verification");
  must(await db.from("profiles").update({ hub_onboarded_at: new Date().toISOString() }).eq("id", id).select("id"), "profile");
  return { id, email, name };
}

async function as(browser: Browser, email: string, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  await signIn(page, email);
  return { context, page };
}

async function home(page: Page) {
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1, name: /^Hi / })).toBeVisible();
}
const sectionsOnHome = (page: Page) => page.locator("[data-home-section]").evaluateAll((els) => els.map((e) => e.getAttribute("data-home-section")));
const phone = (page: Page) => page.setViewportSize({ width: 375, height: 800 });
const laptop = (page: Page) => page.setViewportSize({ width: 1280, height: 900 });

/**
 * The learning card on a laptop: a calm card in the family of the quote card. A small rounded picture
 * at the left, the course beside it in dark text (nothing sits over a photo), the button at the right.
 */
async function expectCalmLearningCard(page: Page, card: Locator, button: string) {
  await expect(card).toBeVisible();
  const look = (l: Locator) => l.evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).borderRadius, getComputedStyle(e).boxShadow]);
  expect(await look(card)).toEqual(await look(page.locator('[data-home-section="quote_cta"] section')));
  expect((await card.boundingBox())!.height).toBeLessThan(200);
  const thumb = (await card.locator("[data-learning-thumb]").boundingBox())!;
  expect([Math.round(thumb.width), Math.round(thumb.height)]).toEqual([96, 72]);
  await expect(card.locator("[data-learning-thumb]")).toHaveCSS("border-radius", /^(?!0px)/);
  // The picture, or the branded placeholder when there is none: never an empty box.
  await expect(card.locator("[data-learning-thumb]").locator('img, [data-home-placeholder="course"]')).toHaveCount(1);
  const title = card.getByRole("heading", { level: 2 });
  await expect(title).toHaveCSS("color", "rgb(29, 26, 24)");
  const t = (await title.boundingBox())!;
  const b = (await card.getByRole("link", { name: button }).boundingBox())!;
  expect(t.x).toBeGreaterThanOrEqual(thumb.x + thumb.width);
  expect(b.x).toBeGreaterThanOrEqual(t.x + t.width - 1);
  expect(b.height).toBeGreaterThanOrEqual(44);
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test.beforeAll(async () => {
  found = await snapshotHome();
  // The standard Home, whatever staff or another test stored.
  await clearHome();
  const faqs = must(
    await db.from("hub_faqs").select("id, question, answer, sort_order, created_at, category:hub_faq_categories!inner(sort_order)").eq("status", "published").ilike("question", "%commission%"),
    "faqs",
  ) as unknown as { id: string; question: string; answer: string; sort_order: number; created_at: string; category: { sort_order: number } }[];
  faqs.sort((a, b) => a.category.sort_order - b.category.sort_order || a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
  commission = commissionLine(pickCommissionFaq(faqs));
});

test.afterAll(async () => {
  await restoreHome(found);
  if (users.length) await db.from("hub_quote_requests").delete().in("agent_id", users);
  if (offers.length) await db.from("hub_offers").delete().in("id", offers);
  if (trips.length) await db.from("hub_fam_trips").delete().in("id", trips);
  await course?.remove();
  for (const id of users) await db.auth.admin.deleteUser(id).catch(() => {});
});

/* ================================================================ Home */
test("Home for a new advisor leads with the quote card and still offers a first lesson", async ({ browser }) => {
  const advisor = await createAdvisor("Nina Newcomer");
  const { context, page } = await as(browser, advisor.email);
  await home(page);

  const shown = await sectionsOnHome(page);
  // No quotes yet, so "Your quotes" takes no room; the rest is the standard order.
  expect(shown).toEqual(["quote_cta", "lead", "modules", "fam_trips", "offers"].filter((id) => shown.includes(id)));
  expect(shown.slice(0, 3)).toEqual(["quote_cta", "lead", "modules"]);
  expect(shown).not.toContain("quotes");

  // One obvious first step for each path.
  const quoteCard = page.locator('[data-home-section="quote_cta"]');
  await expect(quoteCard.getByRole("heading", { name: "Need a quote for a client?" })).toBeVisible();
  await expect(quoteCard.getByRole("link", { name: "Request a quote" })).toHaveAttribute("href", "/quotes/new");
  await expect(page.locator('[data-home-section="lead"]').getByText("Start learning")).toBeVisible();
  await expect(page.locator("[data-home-finished]")).toHaveCount(0);
  // Nothing started yet: the card offers a course to start, with no progress bar.
  const startCard = page.locator('[data-home-learning="start"]');
  await expectCalmLearningCard(page, startCard, "Start learning");
  await expect(startCard.getByRole("link", { name: "Start learning" })).toHaveAttribute("href", /^\/courses\//);
  await expect(startCard.getByRole("progressbar")).toHaveCount(0);

  // The commission sentence sits in the quote card and leads to the FAQ, already open.
  const line = quoteCard.locator("[data-commission-line]");
  if (commission) {
    await expect(line).toContainText(commission.text);
    await expect(line.getByRole("link", { name: commission.linkLabel })).toHaveAttribute("href", commission.href);
  } else {
    await expect(line).toHaveCount(0);
  }
  expect(await sidewaysOverflow(page)).toBe(0);
  await page.screenshot({ path: shot("home-new-advisor-1280.png"), fullPage: true });

  // Keyboard: after the greeting come the commission link (when there is one) and then the quote button.
  await page.locator("h1").evaluate((h) => {
    (h as HTMLElement).tabIndex = -1;
    (h as HTMLElement).focus();
  });
  await page.keyboard.press("Tab");
  if (commission) {
    await expect(page.locator(":focus")).toHaveText(commission.linkLabel);
    await page.keyboard.press("Tab");
  }
  await expect(page.locator(":focus")).toHaveText(/Request a quote/);

  await phone(page);
  await home(page);
  expect(await sidewaysOverflow(page)).toBe(0);
  await expect(quoteCard.getByRole("link", { name: "Request a quote" })).toBeVisible();
  if (commission) await expect(line).toBeVisible();
  await page.screenshot({ path: shot("home-new-advisor-375.png"), fullPage: true });

  if (commission) {
    await laptop(page);
    await home(page);
    await line.getByRole("link", { name: commission.linkLabel }).click();
    await expect(page).toHaveURL(/\/faqs\?open=/);
    const question = page.locator(`#faq-${commission.href.split("#faq-")[1]}`);
    await expect(question.getByRole("button").first()).toHaveAttribute("aria-expanded", "true");
    await expect(question.getByRole("region")).toBeVisible();
  }
  await context.close();
});

test("an advisor in the middle of a course is offered to continue, under the quote card", async ({ browser }) => {
  const advisor = await createAdvisor("Mia Midway");
  const first = await firstMasterclass();
  const row = must(await db.from("courses").select("id").eq("slug", first.slug).single(), "course");
  const now = new Date().toISOString();
  must(await db.from("enrollments").insert({ user_id: advisor.id, course_id: row.id, started_at: now, last_activity_at: now, progress_pct: 40 }).select("id"), "enrollment");

  const { context, page } = await as(browser, advisor.email);
  await home(page);
  const shown = await sectionsOnHome(page);
  expect(shown.indexOf("quote_cta")).toBe(0);
  expect(shown.indexOf("lead")).toBe(1);
  const lead = page.locator('[data-home-section="lead"]');
  await expect(lead.getByRole("heading", { name: first.title })).toBeVisible();
  await expect(lead.getByText("Continue learning")).toBeVisible();
  await expect(lead.getByText(/^Up next:/)).toBeVisible();
  // The card: the course, the next lesson, a slim bar with the percentage in words, and the button at the right.
  const card = lead.locator('[data-home-learning="continue"]');
  await expectCalmLearningCard(page, card, "Continue learning");
  await expect(card.getByRole("progressbar", { name: "Course progress" })).toHaveAttribute("aria-valuenow", "40");
  await expect(card.locator("[data-learning-progress]")).toContainText("40%");
  expect((await card.getByRole("progressbar").boundingBox())!.height).toBeLessThanOrEqual(8);
  await expect(card.getByRole("link", { name: "Continue learning" })).toHaveAttribute("href", new RegExp(`^/learn/${first.slug}/`));
  await page.screenshot({ path: shot("home-learning-card-1280.png") });
  await context.close();
});

test("an advisor who finished every course gets a plain well-done card with a next step", async ({ browser }) => {
  const advisor = await createAdvisor("Fay Finished");
  const done = new Date().toISOString();
  const all = must(await db.from("courses").select("id").eq("status", "published"), "courses");
  must(await db.from("enrollments").insert(all.map((c) => ({ user_id: advisor.id, course_id: c.id, started_at: done, last_activity_at: done, completed_at: done, progress_pct: 100 }))).select("id"), "enrollments");

  const { context, page } = await as(browser, advisor.email);
  await home(page);
  const card = page.locator("[data-home-finished]");
  await expect(card).toBeVisible();
  await expect(card.getByRole("heading", { name: /^You have finished every (masterclass|course)$/ })).toBeVisible();
  await expect(card.getByRole("link", { name: "See your certificates" })).toHaveAttribute("href", "/certificates");
  // The next useful thing: the current offers when there are any, or else a quote.
  const hasOffers = (await sectionsOnHome(page)).includes("offers");
  if (hasOffers) await expect(card.getByRole("link", { name: "See current offers" })).toHaveAttribute("href", "/offers");
  else await expect(card.getByRole("link", { name: "Quote a trip for a client" })).toHaveAttribute("href", "/quotes/new");
  // It takes the learning card's place, under the quote card.
  expect((await sectionsOnHome(page)).slice(0, 2)).toEqual(["quote_cta", "lead"]);
  await expect(page.getByText("Start learning")).toHaveCount(0);
  await expect(page.locator("[data-home-learning]")).toHaveCount(0);
  expect(await sidewaysOverflow(page)).toBe(0);
  await page.screenshot({ path: shot("home-finished-everything-1280.png"), fullPage: true });

  await phone(page);
  await home(page);
  await expect(card).toBeVisible();
  expect(await sidewaysOverflow(page)).toBe(0);
  await page.screenshot({ path: shot("home-finished-everything-375.png"), fullPage: true });
  await context.close();
});

test("an advisor with an open quote sees it right under the quote card, with whose turn it is", async ({ browser }) => {
  const advisor = await createAdvisor("Olga Openquote");
  const title = `E2E selling open quote ${stamp}`;
  must(await db.from("hub_quote_requests").insert({ agent_id: advisor.id, client_key: crypto.randomUUID(), title, adults: 2 }).select("id"), "request");

  const { context, page } = await as(browser, advisor.email);
  await home(page);
  expect((await sectionsOnHome(page)).slice(0, 3)).toEqual(["quote_cta", "quotes", "lead"]);
  const quotes = page.locator('[data-home-section="quotes"]');
  await expect(quotes.getByRole("heading", { name: "Your quotes" })).toBeVisible();
  const row = quotes.getByRole("link", { name: new RegExp(title) });
  await expect(row).toBeVisible();
  await expect(row).toContainText("Our team is preparing your quote.");
  await expect(row).toContainText("Request received");
  await phone(page);
  await home(page);
  expect(await sidewaysOverflow(page)).toBe(0);
  await context.close();
});

test("Admin > Home has no commission box, and a wording stored earlier is not shown", async ({ browser }) => {
  const advisor = await createAdvisor("Cora Commission");
  // What an older version let staff save. The column stays; nothing reads it.
  const old = `Old wording that must not show. (${stamp})`;
  must(await db.from("hub_home_settings").upsert({ id: true, commission_note: old }, { onConflict: "id" }).select("id"), "old wording");

  const admin = await as(browser, ADMIN);
  await admin.page.goto("/admin/home");
  await admin.page.getByRole("button", { name: "Help: Sections on Home" }).click();
  await expect(admin.page.getByText(/The standard layout puts quotes first/)).toBeVisible();
  await expect(admin.page.locator("[data-commission-form]")).toHaveCount(0);
  await expect(admin.page.getByText(/commission/i)).toHaveCount(0);
  await expect(admin.page.getByRole("button", { name: /commission/i })).toHaveCount(0);
  await admin.context.close();

  const { context, page } = await as(browser, advisor.email);
  await home(page);
  const line = page.locator('[data-home-section="quote_cta"] [data-commission-line]');
  await expect(page.getByText(old)).toHaveCount(0);
  if (commission) await expect(line).toContainText(commission.text);
  else await expect(line).toHaveCount(0);
  await page.goto("/quotes/new");
  await expect(page.getByText(old)).toHaveCount(0);
  if (commission) await expect(page.locator("[data-commission-line]")).toContainText(commission.text);
  await context.close();
  // The row was made by this test; this file started from none.
  await clearHome();
});

/* ================================================================ offers */
const OFFER_TITLE = `E2E selling offer ${stamp}`;
const OFFER_SLUG = `e2e-selling-offer-${stamp}`;
let offerId = "";
let advisorForOffer: Awaited<ReturnType<typeof createAdvisor>>;

test("staff fill in what an advisor needs to pitch an offer, by keyboard", async ({ browser }) => {
  const offer = must(await db.from("hub_offers").insert({ slug: OFFER_SLUG, title: OFFER_TITLE, excerpt: "Made by the e2e suite.", status: "published", sort_order: 900 }).select("id").single(), "offer");
  offerId = offer.id;
  offers.push(offer.id);

  const { context, page } = await as(browser, ADMIN);
  await page.goto(`/admin/offers/${offer.id}`);
  await openFold(page);
  const block = page.locator("[data-offer-pitch]");
  await expect(block).toBeVisible();
  // Tab moves through the block in reading order; Enter in a list starts the next line.
  await block.getByLabel(/^Nights/).focus();
  await page.keyboard.type("4");
  await page.keyboard.press("Tab");
  await expect(block.getByLabel(/^Places/)).toBeFocused();
  await page.keyboard.type("Arenal, Manuel Antonio");
  await page.keyboard.press("Tab");
  await expect(block.getByLabel(/^Who it suits/)).toBeFocused();
  await page.keyboard.type("Couples who want the volcano and the beach in one short trip.");
  await page.keyboard.press("Tab");
  await expect(block.getByLabel(/^What is included/)).toBeFocused();
  await page.keyboard.type("Hotels with breakfast");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Private transfers");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Two guided tours");
  await page.keyboard.press("Tab");
  await expect(block.getByLabel(/^What is not included/)).toBeFocused();
  await page.keyboard.type("International flights");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Travel insurance");
  await page.getByRole("button", { name: "Save offer" }).click();
  await expect(page.getByText("Offer saved").first()).toBeVisible();

  const stored = must(await db.from("hub_offers").select("nights, places, ideal_client, included, not_included, course_id").eq("id", offer.id).single(), "stored offer");
  expect(stored).toEqual({
    nights: 4,
    places: ["Arenal", "Manuel Antonio"],
    ideal_client: "Couples who want the volcano and the beach in one short trip.",
    included: ["Hotels with breakfast", "Private transfers", "Two guided tours"],
    not_included: ["International flights", "Travel insurance"],
    course_id: null,
  });

  // A number that makes no sense is refused in plain words, and nothing is stored.
  await block.getByLabel(/^Nights/).fill("0");
  await page.getByRole("button", { name: "Save offer" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /“Nights” must be a number from 1 to 60/ }).first()).toBeVisible();
  expect(must(await db.from("hub_offers").select("nights").eq("id", offer.id).single(), "nights").nights).toBe(4);
  await context.close();
});

test("the offer page shows the facts, and “Request a quote for this” starts the request with them", async ({ browser }) => {
  advisorForOffer = await createAdvisor("Opal Offer");
  const { context, page } = await as(browser, advisorForOffer.email);

  // An offer with none of the new facts looks as it always did.
  const plain = must(await db.from("hub_offers").select("slug").eq("status", "published").neq("id", offerId).is("nights", null).eq("places", "{}").is("valid_from", null).is("valid_until", null).limit(1), "plain offer");
  if (plain[0]) {
    await page.goto(`/offers/${plain[0].slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("[data-offer-pitch]")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "At a glance" })).toHaveCount(0);
  }

  await page.goto(`/offers/${OFFER_SLUG}`);
  const facts = page.locator("[data-offer-pitch]");
  await expect(page.getByRole("heading", { name: "At a glance" })).toBeVisible();
  await expect(facts).toContainText("4 nights");
  await expect(facts).toContainText("Arenal");
  await expect(facts).toContainText("Manuel Antonio");
  await expect(facts).toContainText("Couples who want the volcano and the beach in one short trip.");
  await expect(facts.getByRole("heading", { name: "Included", exact: true })).toBeVisible();
  await expect(facts.getByRole("heading", { name: "Not included" })).toBeVisible();
  await expect(facts.getByRole("listitem")).toHaveText(["Hotels with breakfast", "Private transfers", "Two guided tours", "International flights", "Travel insurance"]);
  if (commission) await expect(page.locator("[data-commission-line]").filter({ visible: true })).toContainText(commission.text);
  expect(await sidewaysOverflow(page)).toBe(0);
  await page.screenshot({ path: shot("offer-all-fields-1280.png"), fullPage: true });

  await phone(page);
  await page.goto(`/offers/${OFFER_SLUG}`);
  await expect(facts).toBeVisible();
  expect(await sidewaysOverflow(page)).toBe(0);
  if (commission) await expect(page.locator("[data-commission-line]").filter({ visible: true })).toHaveCount(1);
  await page.screenshot({ path: shot("offer-all-fields-375.png"), fullPage: true });
  await laptop(page);
  await page.goto(`/offers/${OFFER_SLUG}`);

  await page.getByRole("link", { name: "Request a quote for this" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(new RegExp(`/quotes/new\\?offer=${OFFER_SLUG}`));
  await expect(page.getByText(/^About:/)).toContainText(OFFER_TITLE);
  await expect(page.getByText(/We filled in the nights and the places from the offer/)).toBeVisible();
  await expect(page.getByLabel(/^Nights/)).toHaveValue("4");
  await expect(page.getByLabel("What would they like to do?")).toHaveValue("Places in the offer: Arenal, Manuel Antonio");
  if (commission) await expect(page.locator("[data-commission-line]")).toContainText(commission.text);
  await phone(page);
  expect(await sidewaysOverflow(page)).toBe(0);
  await laptop(page);

  await page.getByLabel("Anything else we should know").fill("Sometime in May. A honeymoon.");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page).toHaveURL(/\/quotes\/\d+\?sent=1/);
  const quoteId = Number(/\/quotes\/(\d+)/.exec(page.url())![1]);
  const stored = must(await db.from("hub_quote_requests").select("source_kind, source_slug, source_title, nights, interests, course_id").eq("id", quoteId).single(), "request");
  expect(stored).toEqual({ source_kind: "offer", source_slug: OFFER_SLUG, source_title: OFFER_TITLE, nights: 4, interests: "Places in the offer: Arenal, Manuel Antonio", course_id: null });
  await context.close();

  // The team sees which offer it came from: on the request in Admin, and in the email they are sent.
  const admin = await as(browser, ADMIN);
  await admin.page.goto(`/admin/quotes/${quoteId}`);
  await openRow(admin.page, "trip");
  await expect(admin.page.getByText("Requested from").first()).toBeVisible();
  await expect(admin.page.getByText(`Offer: ${OFFER_TITLE}`).first()).toBeVisible();
  await expect(admin.page.getByText("Places in the offer: Arenal, Manuel Antonio").first()).toBeVisible();
  await admin.context.close();
  await expect
    .poll(async () => JSON.stringify((await db.from("hub_email_outbox").select("payload").eq("kind", "quote").order("id", { ascending: false }).limit(40)).data ?? []).includes(`Offer: ${OFFER_TITLE}`), {
      timeout: 30_000,
      message: "the email to the team names the offer",
    })
    .toBe(true);
});

/* ================================================================ after a masterclass */
test("a finished masterclass shows one next step, and the request remembers the masterclass", async ({ browser }) => {
  test.setTimeout(180_000);
  course = await createTestCourse();
  const advisor = await createAdvisor("Greta Graduate");
  const done = new Date().toISOString();
  must(await db.from("enrollments").insert({ user_id: advisor.id, course_id: course.id, started_at: done, last_activity_at: done, completed_at: done, progress_pct: 100 }).select("id"), "enrollment");

  // Someone who has not finished sees no next step.
  const other = await as(browser, advisorForOffer.email);
  await other.page.goto(`/courses/${course.slug}`);
  await expect(other.page.getByRole("heading", { level: 1, name: course.title })).toBeVisible();
  await expect(other.page.locator("[data-course-next-step]")).toHaveCount(0);
  await other.context.close();

  const { context, page } = await as(browser, advisor.email);
  await page.goto(`/courses/${course.slug}`);
  const step = page.locator("[data-course-next-step]");
  await expect(step).toHaveAttribute("data-course-next-step", "quote");
  await expect(step.getByRole("heading", { name: "Your next step" })).toBeVisible();
  const quoteLink = step.getByRole("link", { name: "Quote a trip like this" });
  await expect(quoteLink).toHaveAttribute("href", `/quotes/new?course=${course.slug}`);
  // One primary action: what was there before is still there, as a secondary button.
  const review = page.getByRole("link", { name: "Review course" }).filter({ visible: true });
  await expect(review).toHaveCount(1);
  const colour = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await colour(quoteLink)).not.toBe(await colour(review));
  expect(await sidewaysOverflow(page)).toBe(0);
  await page.screenshot({ path: shot("course-next-step-1280.png"), fullPage: true });
  await phone(page);
  await page.goto(`/courses/${course.slug}`);
  await expect(step).toBeVisible();
  expect(await sidewaysOverflow(page)).toBe(0);
  await page.screenshot({ path: shot("course-next-step-375.png"), fullPage: true });
  await laptop(page);

  // The last lesson's finished state carries the same step, above "Back to course".
  await page.goto(`/learn/${course.slug}/${course.quizLessonId}`);
  await expect(page.locator("[data-course-next-step]")).toHaveCount(1);
  await expect(page.getByRole("link", { name: /Finished\s*Back to course/ })).toBeVisible();
  expect(await sidewaysOverflow(page)).toBe(0);
  await page.locator("[data-course-next-step]").getByRole("link", { name: "Quote a trip like this" }).click();

  await expect(page).toHaveURL(new RegExp(`/quotes/new\\?course=${course.slug}`));
  await expect(page.getByText(/^Started from the masterclass:/)).toContainText(course.title);
  await page.getByLabel("Anything else we should know").fill("A family of four, next summer.");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page).toHaveURL(/\/quotes\/\d+\?sent=1/);
  const quoteId = Number(/\/quotes\/(\d+)/.exec(page.url())![1]);
  const stored = must(await db.from("hub_quote_requests").select("source_kind, source_slug, source_title, course_id").eq("id", quoteId).single(), "request");
  expect(stored).toEqual({ source_kind: "course", source_slug: course.slug, source_title: course.title, course_id: course.id });

  const admin = await as(browser, ADMIN);
  await admin.page.goto(`/admin/quotes/${quoteId}`);
  await openRow(admin.page, "trip");
  await expect(admin.page.getByText("Started from the masterclass").first()).toBeVisible();
  await expect(admin.page.getByText(course.title).first()).toBeVisible();

  // Staff link the test offer to this masterclass on the offer's form: the next step becomes that offer.
  await admin.page.goto(`/admin/offers/${offerId}`);
  await openFold(admin.page);
  await admin.page.getByLabel(/^Suggest this offer after a masterclass/).selectOption({ label: course.title });
  await admin.page.getByRole("button", { name: "Save offer" }).click();
  await expect(admin.page.getByText("Offer saved").first()).toBeVisible();
  await admin.context.close();
  expect(must(await db.from("hub_offers").select("course_id").eq("id", offerId).single(), "offer").course_id).toBe(course.id);

  await page.goto(`/courses/${course.slug}`);
  await expect(step).toHaveAttribute("data-course-next-step", "offer");
  await expect(step).toContainText(OFFER_TITLE);
  await expect(step.getByRole("link", { name: "See the offer" })).toHaveAttribute("href", `/offers/${OFFER_SLUG}`);
  await expect(step.getByRole("link", { name: "Quote a trip like this" })).toHaveCount(0);
  await page.screenshot({ path: shot("course-next-step-offer-1280.png"), fullPage: true });

  // An offer that advisors can no longer see does not hold the step: it goes back to the quote.
  must(await db.from("hub_offers").update({ status: "archived" }).eq("id", offerId).select("id"), "archive");
  await page.goto(`/courses/${course.slug}`);
  await expect(step).toHaveAttribute("data-course-next-step", "quote");
  must(await db.from("hub_offers").update({ status: "published", course_id: null }).eq("id", offerId).select("id"), "republish");
  await context.close();
});

/* ================================================================ FAM trips */
test("FAM trips show cost, deadline and spots, close after the deadline, and record who opened the form", async ({ browser }) => {
  test.setTimeout(180_000);
  const base = { nights: 5, regions: ["Guanacaste"], status: "published", sort_order: 900, starts_on: costaRicaDay(40), timing_label: "E2E dates", cta_url: "https://example.com/e2e-interest-form" };
  const open = must(
    await db
      .from("hub_fam_trips")
      .insert({ ...base, slug: `e2e-selling-open-${stamp}`, title: `E2E selling open trip ${stamp}`, summary: "Deadline ahead. Made by the e2e suite.", apply_deadline: costaRicaDay(0), advisor_cost: "$1,200 per person, land only", apply_note: "Advisors who sold a Costa Rica trip this year.", spots: 12, spots_left_note: "3 left" })
      .select("id, slug, title")
      .single(),
    "open trip",
  );
  const closed = must(
    await db
      .from("hub_fam_trips")
      .insert({ ...base, slug: `e2e-selling-closed-${stamp}`, title: `E2E selling closed trip ${stamp}`, summary: "Deadline passed. Made by the e2e suite.", apply_deadline: costaRicaDay(-1), spots: 8 })
      .select("id, slug, title")
      .single(),
    "closed trip",
  );
  trips.push(open.id, closed.id);
  const advisor = await createAdvisor("Tess Traveller");
  const { context, page } = await as(browser, advisor.email);

  // The renamed action, on both lists.
  await page.goto("/offers");
  await expect(page.getByRole("link", { name: "Quote a trip for a client" })).toHaveAttribute("href", "/quotes/new");
  await page.goto("/fam-trips");
  await expect(page.getByRole("link", { name: "Quote a trip for a client" })).toHaveAttribute("href", "/quotes/new");
  await expect(page.getByText("Quote your own trip")).toHaveCount(0);

  // The cards.
  const openCard = page.getByRole("link", { name: new RegExp(escape(open.title)) });
  const closedCard = page.getByRole("link", { name: new RegExp(escape(closed.title)) });
  await expect(openCard).toContainText("$1,200 per person, land only");
  await expect(openCard).toContainText("Apply by");
  await expect(openCard).toContainText("12 spots · 3 left");
  await expect(openCard).not.toContainText("Applications closed");
  // Past its deadline the trip is still listed, marked closed.
  await expect(closedCard).toContainText("Applications closed");
  await expect(closedCard).toContainText("8 spots");
  await expect(closedCard).not.toContainText("Apply by");
  // A trip with none of the new facts has none of the new words on its card.
  const bare = must(
    await db.from("hub_fam_trips").select("title").eq("status", "published").is("advisor_cost", null).is("apply_deadline", null).is("spots", null).is("spots_left_note", null).or(`starts_on.is.null,starts_on.gte.${costaRicaDay(0)}`).limit(1),
    "bare trip",
  );
  if (bare[0]) {
    const bareCard = page.getByRole("link", { name: new RegExp(escape(bare[0].title)) }).first();
    await expect(bareCard).not.toContainText(/Applications closed|Apply by|\d spots?\b/);
  }
  expect(await sidewaysOverflow(page)).toBe(0);
  await openCard.scrollIntoViewIfNeeded();
  await openCard.screenshot({ path: shot("fam-card-new-fields-1280.png") });
  await closedCard.screenshot({ path: shot("fam-card-applications-closed-1280.png") });
  await phone(page);
  await page.goto("/fam-trips");
  expect(await sidewaysOverflow(page)).toBe(0);
  await openCard.scrollIntoViewIfNeeded();
  await openCard.screenshot({ path: shot("fam-card-new-fields-375.png") });
  await laptop(page);

  // The open trip's page.
  await page.goto(`/fam-trips/${open.slug}`);
  const facts = page.locator("[data-fam-facts]");
  await expect(page.getByRole("heading", { name: "Good to know" })).toBeVisible();
  await expect(facts).toContainText("Cost to you");
  await expect(facts).toContainText("$1,200 per person, land only");
  await expect(facts).toContainText("Who can apply");
  await expect(facts).toContainText("Advisors who sold a Costa Rica trip this year.");
  await expect(facts).toContainText("Apply by");
  await expect(facts).toContainText("12 spots · 3 left");
  await expect(page.getByText("Applications closed")).toHaveCount(0);
  expect(await sidewaysOverflow(page)).toBe(0);
  await page.screenshot({ path: shot("fam-trip-page-1280.png"), fullPage: true });
  await phone(page);
  await page.goto(`/fam-trips/${open.slug}`);
  await expect(facts).toBeVisible();
  expect(await sidewaysOverflow(page)).toBe(0);
  await laptop(page);
  await page.goto(`/fam-trips/${open.slug}`);

  // Nothing is recorded until the form is opened. Then one line a day, however often.
  const opens = async (trip: string) => must(await db.from("hub_fam_interest_opens").select("user_id, opened_on").eq("fam_trip_id", trip), "opens");
  expect(await opens(open.id)).toEqual([]);
  await page.getByRole("link", { name: /Register interest/ }).filter({ visible: true }).click();
  await expect(page).toHaveURL(new RegExp(`/fam-trips/${open.slug}/interest`));
  await expect(page.getByRole("heading", { name: "Register your interest" })).toBeVisible();
  // A plain link, not a Zoho form: nothing from Zoho is loaded by this test.
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open the form (new tab)" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Register your interest" })).toBeVisible();
  expect(await opens(open.id)).toEqual([{ user_id: advisor.id, opened_on: costaRicaDay(0) }]);

  // The closed trip's page: no form, and its address leads back to the trip.
  await page.goto(`/fam-trips/${closed.slug}`);
  await expect(page.getByRole("heading", { name: "Applications closed" })).toBeVisible();
  await expect(page.locator("[data-fam-facts]")).toContainText("Applications closed on");
  await expect(page.getByRole("link", { name: /Register interest/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ask about the next trip" }).filter({ visible: true })).toHaveAttribute("href", /^mailto:sales@travelxm\.com/);
  await page.screenshot({ path: shot("fam-trip-closed-1280.png"), fullPage: true });
  await phone(page);
  await page.goto(`/fam-trips/${closed.slug}`);
  await expect(page.locator("[data-fam-closed]")).toBeVisible();
  expect(await sidewaysOverflow(page)).toBe(0);
  await laptop(page);
  await page.goto(`/fam-trips/${closed.slug}/interest`);
  await expect(page).toHaveURL(new RegExp(`/fam-trips/${closed.slug}$`));
  expect(await opens(closed.id)).toEqual([]);
  await context.close();

  // The team: the count and the list on the trip's Admin page; their own visit to the form is not counted.
  const admin = await as(browser, ADMIN);
  await admin.page.goto(`/fam-trips/${open.slug}/interest`);
  await expect(admin.page.getByRole("heading", { name: "Register your interest" })).toBeVisible();
  await admin.page.goto(`/admin/fam-trips/${open.id}`);
  const panel = admin.page.locator("[data-fam-interest]");
  await expect(panel.getByRole("heading", { name: "Advisors who opened the interest form: 1" })).toBeVisible();
  await expect(panel).toContainText("Tess Traveller");
  await expect(panel.getByRole("link", { name: advisor.email })).toHaveAttribute("href", `mailto:${advisor.email}`);
  await expect(panel).toContainText("Selling Test Travel");
  await admin.page.goto(`/admin/fam-trips/${closed.id}`);
  await expect(admin.page.locator("[data-fam-interest]")).toContainText("Nobody has opened the form yet.");

  // The form: staff change "Spots left" by hand, and a deadline after the start is refused.
  const block = admin.page.locator("[data-fam-apply]");
  await openFold(admin.page);
  await expect(block.getByLabel(/^Spots left/)).toHaveValue("");
  await block.getByLabel(/^Cost to the advisor/).fill("$900 per person");
  await block.getByLabel(/^Spots left/).fill("Last 2 spots");
  await admin.page.getByRole("button", { name: "Save trip" }).click();
  await expect(admin.page.getByText("Trip saved").first()).toBeVisible();
  expect(must(await db.from("hub_fam_trips").select("advisor_cost, spots, spots_left_note, apply_deadline").eq("id", closed.id).single(), "trip")).toEqual({
    advisor_cost: "$900 per person",
    spots: 8,
    spots_left_note: "Last 2 spots",
    apply_deadline: costaRicaDay(-1),
  });
  await block.getByLabel(/^Last day to apply/).fill(costaRicaDay(60));
  await admin.page.getByRole("button", { name: "Save trip" }).click();
  await expect(admin.page.getByRole("alert").filter({ hasText: "cannot be after the trip starts" }).first()).toBeVisible();
  await admin.context.close();
});

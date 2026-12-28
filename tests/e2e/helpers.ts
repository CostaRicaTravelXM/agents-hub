import { expect, type Locator, type Page } from "@playwright/test";
import { adminClient } from "./admin-client";

export const PASSWORD = "Academy2026!";

/** No real tour has this version, so global-teardown.ts takes away these rows and no others. */
export const TEST_ROW = 999;

/**
 * The short tours and the "Getting started" card would cover the page a test
 * works on, so an account is marked as having said no to them, the way the app
 * keeps it. What the person already had stays.
 */
export async function withoutTours(email: string) {
  const db = adminClient();
  const { data } = await db.from("profiles").select("id").ilike("email", email).maybeSingle();
  if (!data) return;
  const rows = ["hub.all", "admin.all", "card.getting-started"].map((tour) => ({ user_id: data.id, tour, status: "skipped", version: TEST_ROW }));
  const { error } = await db.from("hub_tours").upsert(rows, { onConflict: "user_id,tour", ignoreDuplicates: true });
  if (error) throw new Error(`hub_tours: ${error.message}`);
}

/** `tours: true` leaves the tours on, for the tests that are about them. */
export async function signIn(page: Page, email: string, password = PASSWORD, { tours = false } = {}) {
  if (!tours) await withoutTours(email);
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

/** The reader resumes where the shared demo account left off, so a test starts by going to page 1. */
export async function openBookAtPageOne(page: Page) {
  await page.goto("/books");
  await page.getByRole("link", { name: /Costa Rica Golf Magazine/ }).click();
  await expect(page).toHaveURL(/\/read\/costa-rica-golf-magazine/);
  const label = page.getByText(/^Pages? 1(–2)? of \d+/);
  await expect(async () => {
    await page.keyboard.press("Home");
    await expect(label).toBeVisible({ timeout: 800 });
  }).toPass({ timeout: 15_000 });
  // The Home key is saved a moment later; wait so the next reload starts clean.
  await page.waitForTimeout(1800);
  return Number((await label.textContent())!.match(/of (\d+)/)![1]);
}

/** The local mail catcher. E2E_MAILPIT_URL overrides it when the local stack runs on other ports. */
export const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324/api/v1";

/** Reads the confirmation link Supabase sent to Mailpit and opens it. */
export async function confirmEmail(page: Page, email: string) {
  await expect
    .poll(
      async () => {
        const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:"${email}"`)}`);
        const { messages } = (await res.json()) as { messages: { ID: string }[] };
        return messages[0]?.ID ?? null;
      },
      { timeout: 15_000 },
    )
    .not.toBeNull();
  const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  const { messages } = (await res.json()) as { messages: { ID: string }[] };
  const message = (await (await fetch(`${MAILPIT}/message/${messages[0].ID}`)).json()) as { HTML: string };
  const href = /href="([^"]*token_hash[^"]*)"/.exec(message.HTML)?.[1];
  if (!href) throw new Error(`No confirmation link in the email to ${email}`);
  await page.goto(href.replaceAll("&amp;", "&"));
}

/**
 * Answers the two short questions a new advisor meets once after signing up
 * (/welcome), when the page is showing them. `client`: "Yes" goes on to the
 * "request a quote" step and is left there for the test to look at.
 */
export async function answerFirstQuestions(page: Page, opts: { sold?: "Never" | "A few trips" | "Regularly"; client?: "Yes" | "Not yet" } = {}) {
  await page.getByRole("group", { name: "Have you sold Costa Rica before?" }).getByText(opts.sold ?? "Never", { exact: true }).click();
  await page.getByRole("group", { name: /client interested in Costa Rica right now/ }).getByText(opts.client ?? "Not yet", { exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
}

/**
 * Registers by password and confirms the email. The host agency question gets
 * `host` ("No" unless told otherwise) and the two questions after the first
 * sign-in are answered ("Never", "Not yet"), so the test lands where a settled
 * account would. `questions: false` leaves the advisor on the questions screen.
 */
export async function register(page: Page, opts: { name: string; email: string; next?: string; host?: "Yes" | "No" | "Not sure"; hostAgency?: string; business?: string; questions?: boolean }) {
  const [firstName, ...rest] = opts.name.split(" ");
  await page.goto(`/register${opts.next ? `?next=${encodeURIComponent(opts.next)}` : ""}`);
  await page.getByLabel("First name").fill(firstName);
  await page.getByLabel("Last name").fill(rest.join(" ") || "Tester");
  await page.getByLabel("Email").fill(opts.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("group", { name: "Do you book through a host agency?" }).getByText(opts.host ?? "No", { exact: true }).click();
  if (opts.hostAgency) await page.getByLabel("Your host agency’s name").fill(opts.hostAgency);
  if (opts.business) await page.getByLabel("Your business name").fill(opts.business);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your inbox")).toBeVisible();
  await withoutTours(opts.email);
  await confirmEmail(page, opts.email);
  await page.waitForURL((u) => !u.pathname.startsWith("/auth") && !u.pathname.startsWith("/register"));
  if (opts.questions === false) return;
  // A new account is asked two short questions once, then goes on to the page it wanted.
  await expect(page).toHaveURL(/\/welcome/);
  await answerFirstQuestions(page);
  await page.waitForURL((u) => !u.pathname.startsWith("/welcome"));
}

export function uniqueEmail(prefix: string) {
  return `${prefix}.${Date.now()}.${Math.floor(Math.random() * 1e4)}@e2e.test`;
}

/**
 * Plays the lesson video at 16x until the player reports completion. Use it on a
 * short video (see course-fixture.ts): a half-hour masterclass takes over a
 * minute and a half even at 16x.
 */
export async function watchVideo(page: Page) {
  await page.getByRole("button", { name: /^Play/ }).first().click();
  await page.evaluate(() => {
    const v = document.querySelector("video")!;
    v.muted = true;
    v.playbackRate = 16;
  });
  // Inside the page: a notification from the previous lesson can still be on screen.
  await expect(page.locator("main").getByText("Lesson complete").first()).toBeVisible({ timeout: 30_000 });
}

export async function markComplete(page: Page) {
  await page.getByRole("button", { name: "Mark as complete" }).click();
  await expect(page.locator("main").getByText("Lesson complete").first()).toBeVisible();
}

/** A calendar day in Costa Rica (UTC-6, no daylight saving), as YYYY-MM-DD. The Hub's dates follow it. */
export function costaRicaDay(offsetDays = 0, now = new Date()) {
  return new Date(now.getTime() - 6 * 3_600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The first masterclass every advisor can open, read from the database, so a test
 * works with the seeded demo catalog and with the imported masterclasses alike.
 */
export async function firstMasterclass(): Promise<{ slug: string; title: string }> {
  const { data, error } = await adminClient()
    .from("courses")
    .select("slug, title, category:categories!inner(slug)")
    .eq("status", "published")
    .eq("visibility", "public")
    .eq("category.slug", "masterclasses")
    .order("sort_order")
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (error || !data) throw new Error(`No published masterclass in the database: ${JSON.stringify(error)}`);
  return { slug: data.slug, title: data.title };
}

/** How many FAM trips an advisor is shown: published, and not past their start date in Costa Rica. */
export async function liveFamTripCount(): Promise<number> {
  const { count, error } = await adminClient()
    .from("hub_fam_trips")
    .select("id", { count: "exact", head: true })
    .eq("status", "published")
    .or(`starts_on.is.null,starts_on.gte.${costaRicaDay(0)}`);
  if (error || count === null) throw new Error(`Could not count FAM trips: ${JSON.stringify(error)}`);
  return count;
}

/**
 * How long what the team sends on a quote waits before it leaves (Admin →
 * Quotes → Settings). Most quote tests set 0, "at once", and put 5 back.
 */
export async function holdMinutes(minutes: number) {
  const { error } = await adminClient().from("hub_quote_desk_settings").upsert({ id: true, hold_minutes: minutes }, { onConflict: "id" });
  if (error) throw new Error(`hold_minutes: ${error.message}`);
}

/** Opens one of the closed lines beside a request in Admin: "notes", "copy", "trip", "payments", "link" or "zoho". */
export const openRow = (page: Page, name: string) => page.locator(`[data-row="${name}"] > summary`).click();

/** The stage a request shows in Admin, on the line across the top. */
export const expectStage = (page: Page, status: string) => expect(page.locator("[data-stage]")).toHaveAttribute("data-stage", status);

/** Opens a closed line of Admin ("More options", "What they can do"), if it is not open yet. */
export async function openFold(within: Page | Locator, label: string | RegExp = "More options") {
  const fold = within.locator("details").filter({ has: within.locator("summary").filter({ hasText: label }) }).last();
  if ((await fold.getAttribute("open")) === null) await fold.locator("> summary").click();
}

/** Chooses something in the "More" menu of a page, or of the row called `name`. */
export async function fromMore(page: Page, item: string, name?: string) {
  await page.getByRole("button", { name: name ? `More: ${name}` : "More", exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

/** The same for a deletion, which always asks first. */
export async function deleteFromMore(page: Page, item: string, name?: string) {
  await fromMore(page, item, name);
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
}

/** Opens every closed line of the page at once, for a test that is not about them. */
export const openAllFolds = (page: Page) => page.locator("main details").evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = true)));

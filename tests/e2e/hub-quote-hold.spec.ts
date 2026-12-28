import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { adminClient, userClient } from "./admin-client";
import { MAILPIT, PASSWORD, costaRicaDay, expectStage, holdMinutes, openRow, signIn, uniqueEmail } from "./helpers";

/**
 * What the team sends on a quote waits a few minutes before it leaves: the bar
 * with the countdown, undo, send now, send later, one email for several things,
 * and nothing for the advisor in between. Also the screen itself: one to four
 * itineraries, the stage line, "See it as the advisor", and a small phone.
 */

const ADMIN = "admin@travelxm.test";
const ADVISOR = "agent@travelxm.test";
const TAG = `Hold ${Date.now().toString(36)}`;
const COLLEAGUE = uniqueEmail("hold.copy");
const PDF = "quotes/12345678-hold-test.pdf";
const made: number[] = [];
const mailBefore = new Set<string>();
const db = adminClient();
let advisor: Awaited<ReturnType<typeof userClient>>;

async function mailTo(email: string): Promise<string[]> {
  const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  return ((await res.json()) as { messages: { ID: string }[] }).messages.map((m) => m.ID);
}
async function as(browser: Browser, email: string, width = 1280): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width, height: 800 } })).newPage();
  await signIn(page, email);
  return page;
}
/** A request the advisor made, moved to `status` when the test needs a later one. */
async function newRequest(name: string, status?: "quoted" | "accepted" | "deposit_paid" | "booked") {
  const { data, error } = await advisor.rpc("create_hub_quote", { p: { title: `${TAG} ${name}`, adults: 2 }, p_client_key: randomUUID() });
  if (error) throw new Error(`Could not create the request: ${error.message}`);
  const { id } = data as { id: number };
  made.push(id);
  if (status) {
    await db.from("hub_quote_proposals").insert({ quote_id: id, version: 1, provider: "link", url: "https://example.com/quotes/one", total_price: 4000 });
    await db.from("hub_quote_requests").update({ status }).eq("id", id);
  }
  return id;
}
const row = async (id: number) => (await db.from("hub_quote_requests").select("*").eq("id", id).single()).data!;
const heldRows = async (id: number) => (await db.from("hub_quote_held").select("*").eq("quote_id", id).order("id")).data!;
const messages = async (id: number) => (await db.from("hub_quote_messages").select("body").eq("quote_id", id).eq("kind", "message").order("id")).data!.map((m) => m.body);
/** The emails the team's work sent about this request, to the advisor and to people in copy (not the receipt of the request itself). */
const emails = async (id: number) => (await db.from("hub_email_outbox").select("to_email, payload").eq("payload->>href", `/quotes/${id}`).neq("payload->>heading", "We received your quote request")).data!;
/** The advisor's bell lines about it, without the receipt either. */
const bell = async (id: number) => (await db.from("hub_notifications").select("updates").eq("href", `/quotes/${id}`).neq("title", "We received your quote request")).data!;
const reply = async (page: Page, text: string) => {
  await page.getByLabel(/^Reply to/).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByLabel(/^Reply to/)).toHaveValue("");
};
const bar = (page: Page) => page.locator("[data-hold-bar]");
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "no horizontal overflow").toBeLessThanOrEqual(0);

test.beforeAll(async () => {
  await holdMinutes(5);
  advisor = await userClient(ADVISOR, PASSWORD);
  for (const id of await mailTo(ADVISOR)) mailBefore.add(id);
});
test.afterAll(async () => {
  await holdMinutes(5);
  for (const id of made)
    for (const href of [`/quotes/${id}`, `/admin/quotes/${id}`]) {
      await db.from("hub_email_outbox").delete().eq("payload->>href", href);
      await db.from("hub_notifications").delete().eq("href", href);
    }
  await db.from("hub_email_outbox").delete().eq("to_email", COLLEAGUE);
  const IDs = [...(await mailTo(COLLEAGUE)), ...(await mailTo(ADVISOR)).filter((id) => !mailBefore.has(id))];
  if (IDs.length) await fetch(`${MAILPIT}/messages`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ IDs }) });
  if (made.length) await db.from("hub_quote_requests").delete().in("id", made);
  const { count } = await db.from("hub_quote_requests").select("id", { count: "exact", head: true }).like("title", `${TAG}%`);
  expect(count, "nothing made by this file is left").toBe(0);
});

test("a quote waits, can be undone with its draft back, and leaves with Send now", async ({ browser }) => {
  test.setTimeout(120_000);
  const id = await newRequest("one quote");
  const page = await as(browser, ADMIN);
  await page.goto(`/admin/quotes/${id}`);
  await page.getByRole("button", { name: "Send the quote" }).click();
  await page.getByRole("button", { name: "Paste a link" }).click();
  await page.getByLabel("Link to the quote").fill("https://example.com/quotes/arenal");
  await page.getByLabel("Total, in US dollars").fill("4250");
  await page.getByLabel("Valid until").fill(costaRicaDay(20));

  // Half-written, it survives leaving the page.
  await page.reload();
  await expect(page.getByText("Your half-written quote is kept.")).toBeVisible();
  await page.getByRole("button", { name: "Send the quote" }).click();
  await expect(page.getByLabel("Total, in US dollars")).toHaveValue("4250");
  await page.getByRole("button", { name: "Send quote" }).click();

  await expect(bar(page)).toContainText("Quote sent. The advisor is told in");
  await expect(bar(page).getByRole("timer")).toHaveText(/^[45]:\d\d$/);
  const first = await bar(page).getByRole("timer").textContent();
  await expect(bar(page).getByRole("timer")).not.toHaveText(first!);
  await expect(page.locator("[data-stage]")).toHaveAttribute("data-stage-pending", "true");
  await expectStage(page, "quoted");
  await expect(page.getByRole("list", { name: "Stages" }).locator('[aria-current="step"]')).toContainText("Not sent yet");
  expect((await row(id)).status, "nothing changed yet").toBe("request");

  // The advisor sees nothing of it, and neither their bell nor their email knows.
  const theirs = await as(browser, ADVISOR);
  await theirs.goto(`/quotes/${id}`);
  await expect(theirs.getByRole("heading", { level: 1 })).toContainText("one quote");
  await expect(theirs.getByText("$4,250")).toHaveCount(0);
  await expect(theirs.getByRole("button", { name: "Accept quote" })).toHaveCount(0);
  expect(await emails(id)).toHaveLength(0);
  expect(await bell(id)).toEqual([]);
  const { data: leak } = await advisor.from("hub_quote_held").select("id").eq("quote_id", id);
  expect(leak ?? [], "the advisor cannot read what waits").toHaveLength(0);

  // The exact email, before it leaves.
  await bar(page).getByRole("button", { name: "Preview the email" }).click();
  await expect(page.getByRole("dialog")).toContainText("Subject:");
  await expect(page.frameLocator('iframe[title="Preview of the email"]').locator("body")).toContainText("Your quote is ready");
  await page.keyboard.press("Escape");

  // In the list it says so too.
  await page.goto(`/admin/quotes?q=${encodeURIComponent(`${TAG} one quote`)}`);
  await expect(page.locator("[data-held]").first()).toContainText("Waiting to be sent");
  await page.goto(`/admin/quotes/${id}`);

  // Undo, with the keyboard: the form opens again with what was typed.
  await bar(page).getByRole("button", { name: "Undo" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Undone. The advisor was told nothing.")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  await expect(page.getByLabel("Link to the quote")).toHaveValue("https://example.com/quotes/arenal");
  await expect(page.getByLabel("Total, in US dollars")).toHaveValue("4250");
  await expectStage(page, "request");

  await page.getByLabel("Total, in US dollars").fill("4300");
  await page.getByRole("button", { name: "Send quote" }).click();
  await bar(page).getByRole("button", { name: "Send now" }).click();
  await expect(bar(page)).toHaveCount(0);
  await expectStage(page, "quoted");
  await expect(page.locator("[data-stage-pending]")).toHaveCount(0);
  expect((await row(id)).status).toBe("quoted");
  expect(await emails(id)).toHaveLength(1);
  await theirs.reload();
  await expect(theirs.getByText("$4,300").first()).toBeVisible();
});

test("five messages are one email, to the advisor and to people in copy, and one line in the bell", async ({ browser }) => {
  test.setTimeout(120_000);
  const id = await newRequest("five messages");
  await db.from("hub_quote_colleagues").insert({ quote_id: id, email: COLLEAGUE, name: "Casey Copy" });
  const page = await as(browser, ADMIN);
  await page.goto(`/admin/quotes/${id}`);
  for (let n = 1; n <= 5; n++) await reply(page, `Message number ${n}`);
  await expect(page.locator("[data-held-message]")).toHaveCount(5);
  await expect(bar(page)).toContainText("5 changes made.");
  expect(await messages(id)).toHaveLength(0);
  expect(await emails(id)).toHaveLength(0);

  // One of them is taken back: its text returns to the box, the other four stay.
  await bar(page).getByRole("button", { name: /^Undo ?: Reply: “Message number 3”/ }).click();
  await expect(page.getByLabel(/^Reply to/)).toHaveValue("Message number 3");
  await expect(page.locator("[data-held-message]")).toHaveCount(4);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator("[data-held-message]")).toHaveCount(5);

  // The countdown ends with the page open: it leaves by itself.
  await db.from("hub_quote_held").update({ release_at: new Date(Date.now() - 1000).toISOString() }).eq("quote_id", id).eq("state", "held");
  await page.reload();
  await expect(bar(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator("[data-held-message]")).toHaveCount(0);
  expect(await messages(id)).toHaveLength(5);
  const sent = await emails(id);
  expect(sent.filter((e) => e.to_email === COLLEAGUE), "one for the person in copy").toHaveLength(1);
  expect(sent.filter((e) => e.to_email !== COLLEAGUE), "one for the advisor").toHaveLength(1);
  expect(await bell(id)).toEqual([{ updates: 5 }]);

  const theirs = await as(browser, ADVISOR);
  await theirs.goto("/dashboard");
  await theirs.getByRole("button", { name: /notification/i }).first().click();
  await expect(theirs.getByText("5 updates").first()).toBeVisible();
});

test("a reply half-written is never lost", async ({ browser }) => {
  const id = await newRequest("draft reply");
  const page = await as(browser, ADMIN);
  await page.goto(`/admin/quotes/${id}`);
  await page.getByLabel(/^Reply to/).fill("Hello, about the hotel");
  await page.goto("/admin/quotes");
  await page.goto(`/admin/quotes/${id}`);
  await expect(page.getByLabel(/^Reply to/)).toHaveValue("Hello, about the hotel");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByLabel(/^Reply to/)).toHaveValue("");
  await page.reload();
  await expect(page.getByLabel(/^Reply to/), "cleared once sent").toHaveValue("");
});

test("send later: tomorrow at 8:00 am or a chosen moment, in Costa Rica time", async ({ browser }) => {
  const id = await newRequest("later");
  const page = await as(browser, ADMIN);
  await page.goto(`/admin/quotes/${id}`);
  await page.getByLabel(/^Reply to/).fill("Good morning!");
  await page.getByRole("button", { name: "Send later" }).click();
  await page.getByRole("menuitem", { name: "Tomorrow, 8:00 am" }).click();
  const planned = page.locator("[data-planned]");
  await expect(planned).toContainText("Good morning!");
  await expect(planned).toContainText("8:00 AM, Costa Rica time");
  await expect(bar(page), "nothing counts down").toHaveCount(0);
  expect(Date.parse((await heldRows(id))[0].release_at)).toBe(Date.parse(`${costaRicaDay(1)}T14:00:00Z`));

  await page.getByLabel(/^Reply to/).fill("And one for Friday.");
  await page.getByRole("button", { name: "Send later" }).click();
  await page.getByRole("menuitem", { name: "Choose a day and time" }).click();
  const dialog = page.getByRole("dialog", { name: "Send later" });
  await dialog.getByRole("button", { name: "Send at this time" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose a day and a time.");
  await dialog.getByLabel("Day").fill(costaRicaDay(4));
  await dialog.getByLabel("Time").fill("15:30");
  await dialog.getByRole("button", { name: "Send at this time" }).click();
  await expect(planned.getByRole("listitem")).toHaveCount(2);
  await expect(planned).toContainText("3:30 PM, Costa Rica time");

  await page.goto(`/admin/quotes?q=${encodeURIComponent(`${TAG} later`)}`);
  await expect(page.locator("[data-planned]").first()).toContainText("Planned for");
  await page.goto(`/admin/quotes/${id}`);

  // One goes back to the box, the other leaves at once.
  await planned.getByRole("listitem").filter({ hasText: "And one for Friday." }).getByRole("button", { name: "Undo" }).click();
  await expect(page.getByLabel(/^Reply to/)).toHaveValue("And one for Friday.");
  await planned.getByRole("listitem").filter({ hasText: "Good morning!" }).getByRole("button", { name: "Send now" }).click();
  await expect(planned).toHaveCount(0);
  expect(await messages(id)).toEqual(["Good morning!"]);
});

test("one to four itineraries in the same form", async ({ browser }) => {
  test.setTimeout(120_000);
  const id = await newRequest("itineraries");
  const page = await as(browser, ADMIN);
  await page.goto(`/admin/quotes/${id}`);
  await page.getByRole("button", { name: "Send the quote" }).click();
  const add = page.getByRole("button", { name: "Add another itinerary" });
  await add.click();
  await add.click();
  await add.click();
  await expect(page.getByRole("group", { name: /^Itinerary \d$/ })).toHaveCount(4);
  await expect(add, "four at most").toHaveCount(0);
  await page.getByRole("button", { name: "Remove itinerary 4" }).click();
  await expect(page.getByRole("group", { name: /^Itinerary \d$/ })).toHaveCount(3);
  await page.getByLabel("One document for all the itineraries").check();
  await page.getByRole("button", { name: "Paste a link" }).click();
  await page.getByLabel("The quote with all the itineraries").fill("https://example.com/quotes/three");
  await page.getByRole("button", { name: "Send quote" }).click();
  await expect(page.getByText("Give itinerary 1 a short name.")).toBeVisible();
  for (const [n, name] of [[1, "Arenal"], [2, "Osa"], [3, "Papagayo"]] as const) {
    await page.locator(`#quote-name-${n}`).fill(name);
    await page.locator(`#quote-total-${n}`).fill(String(4000 + n));
  }
  await page.getByLabel("Valid until").fill(costaRicaDay(20));
  await page.getByRole("button", { name: "Send quote" }).click();
  await expect(bar(page)).toContainText("Quote sent with 3 itineraries.");
  await bar(page).getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("group", { name: /^Itinerary \d$/ })).toHaveCount(3);
  await expect(page.locator("#quote-name-2")).toHaveValue("Osa");

  // Down to one, it is the simple quote again.
  await page.getByRole("button", { name: "Remove itinerary 3" }).click();
  await page.getByRole("button", { name: "Remove itinerary 2" }).click();
  await expect(page.getByLabel("Total, in US dollars")).toHaveCount(1);
  await page.getByLabel("Link to the quote").fill("https://example.com/quotes/one");
  await page.getByRole("button", { name: "Send quote" }).click();
  await expect(bar(page)).toContainText("Quote sent. ");
  expect((await heldRows(id)).at(-1)!.kind).toBe("proposal");
});

test("each step of the stage line asks only what it needs", async ({ browser }) => {
  test.setTimeout(120_000);
  const id = await newRequest("stages", "accepted");
  const page = await as(browser, ADMIN);
  await page.goto(`/admin/quotes/${id}`);
  const stages = page.getByRole("list", { name: "Stages" });
  await expect(stages.getByRole("listitem")).toHaveCount(8);
  await expect(stages.locator('[aria-current="step"]')).toContainText("Accepted");
  await expect(page.getByRole("button", { name: "Change stage" })).toHaveCount(0);

  await stages.getByRole("button", { name: /^Deposit/ }).click();
  const deposit = page.getByRole("dialog", { name: "Record the deposit" });
  await deposit.getByLabel(/^Amount/).fill("1200");
  await deposit.getByLabel("Received on").fill("");
  await deposit.getByRole("button", { name: "Record the deposit" }).click();
  await expect(deposit.getByRole("alert")).toHaveText("Choose the day the deposit arrived.");
  await deposit.getByLabel("Received on").fill(costaRicaDay(0));
  await deposit.getByRole("button", { name: "Record the deposit" }).click();
  await expectStage(page, "deposit_paid");
  expect((await row(id)).status, "shown, not sent").toBe("accepted");

  // The next step works on what waits, too.
  await stages.getByRole("button", { name: /^Booked/ }).click();
  const booked = page.getByRole("dialog", { name: "Move to Booked" });
  await booked.getByLabel(/^Booking or confirmation number/).fill("TXM-HOLD");
  await booked.getByRole("button", { name: "Move to Booked" }).click();
  await expectStage(page, "booked");

  await stages.getByRole("button", { name: /^Completed/ }).click();
  await page.getByRole("dialog", { name: "Move to Completed" }).getByRole("button", { name: "Move to Completed" }).click();
  await expectStage(page, "completed");
  await bar(page).getByRole("button", { name: "Send now" }).click();
  await expect(bar(page)).toHaveCount(0);
  expect((await row(id)).status).toBe("completed");
  const { data: after } = await db.from("hub_quote_after").select("deposit_amount, booking_number").eq("quote_id", id).single();
  expect(after).toEqual({ deposit_amount: 1200, booking_number: "TXM-HOLD" });
  expect(await emails(id), "four changes, one email").toHaveLength(1);
  await expect(stages.getByRole("listitem").filter({ hasText: "Booked" }), "with its day").toContainText(/[A-Z][a-z]{2} \d/);
});

test("closing without telling says Saved, not sent, and undo brings the form back", async ({ browser }) => {
  const id = await newRequest("closing");
  const page = await as(browser, ADMIN);
  await page.goto(`/admin/quotes/${id}`);
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Close this request" }).click();
  const dialog = page.getByRole("dialog", { name: "Close this request" });
  await dialog.getByRole("radio", { name: /^Lost/ }).check();
  await dialog.getByLabel("Reason", { exact: true }).selectOption({ index: 1 });
  await dialog.getByLabel(/^Note for the team/).fill("Went with a cruise.");
  await dialog.getByRole("checkbox", { name: "Tell the advisor" }).uncheck();
  await dialog.getByRole("button", { name: "Close request" }).click();
  await expect(bar(page)).toContainText("You can undo it for");
  await expect(bar(page)).not.toContainText("The advisor is told");
  await expect(bar(page).getByRole("button", { name: "Preview the email" })).toHaveCount(0);
  await bar(page).getByRole("button", { name: "Undo" }).click();
  await expect(dialog.getByLabel(/^Note for the team/)).toHaveValue("Went with a cruise.");
  await expect(dialog.getByRole("checkbox", { name: "Tell the advisor" })).not.toBeChecked();
  expect((await row(id)).status).toBe("request");
});

test("See it as the advisor shows what will leave, and nothing can be done from it", async ({ browser }) => {
  test.setTimeout(120_000);
  const id = await newRequest("as advisor", "quoted");
  await db.from("hub_quote_requests").update({ agent_unread: true }).eq("id", id);
  const page = await as(browser, ADMIN);
  await page.goto(`/admin/quotes/${id}`);
  await reply(page, "Would they enjoy a night tour?");
  await page.getByRole("link", { name: "See it as the advisor" }).click();
  await expect(page.getByText("This is the advisor’s page.")).toBeVisible();
  await expect(page.getByText("Would they enjoy a night tour?")).toBeVisible();
  const main = page.locator("main");
  await expect(main.locator("form, textarea, input, select")).toHaveCount(0);
  // Its buttons are drawn, and dead: `inert` takes no press and no keyboard. Only the policy can be read.
  await expect(main.getByText("Accept quote")).toBeVisible();
  await expect(main.locator("button:enabled:not([inert] button)")).toHaveText(["Cancellation policy"]);
  expect((await row(id)).agent_unread, "still unread for the advisor").toBe(true);
  expect(await messages(id), "looking sends nothing").toHaveLength(0);

  // It is for the team only.
  const theirs = await as(browser, ADVISOR);
  await theirs.goto(`/admin/quotes/${id}/as-advisor`);
  await expect(theirs).not.toHaveURL(/as-advisor/);
});

test("the PDF of a quote not sent yet opens for the team only", async ({ browser }) => {
  const id = await newRequest("held file");
  const team = await userClient(ADMIN, PASSWORD);
  const { data, error } = await team.rpc("hub_quote_hold", { p_quote: id, p_kind: "proposal", p_args: { file_path: PDF, file_name: "Hold test.pdf", file_size: 1000, total_price: 1000 } });
  expect(error).toBeNull();
  const url = `/api/admin/quotes/held/${data!.id}/file`;
  const staff = await as(browser, ADMIN);
  await staff.goto(`/admin/quotes/${id}`);
  await expect(staff.locator(`a[href="${url}"]`).first()).toBeVisible();
  const open = await staff.request.get(url, { maxRedirects: 0 });
  expect(open.status()).toBe(307);
  expect(decodeURIComponent(open.headers().location)).toContain(PDF);
  const theirs = await as(browser, ADVISOR);
  const refused = await theirs.request.get(url, { maxRedirects: 0 });
  expect(refused.headers().location).not.toContain("quotes/12345678");
});

test("a new request for an advisor can carry several itineraries, and waits as one email", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await as(browser, ADMIN);
  await page.goto("/admin/quotes/new");
  await page.getByLabel("The advisor’s email address").fill(ADVISOR);
  await page.getByRole("button", { name: "Look up" }).click();
  await page.getByLabel("Trip or client name").fill(`${TAG} by staff`);
  await page.getByLabel("Anything else we should know").fill("Two ideas to compare.");
  await page.getByText("Attach the quote now").click();
  await page.getByRole("button", { name: "Add another itinerary" }).click();
  await page.getByLabel("One document for all the itineraries").check();
  await page.getByRole("button", { name: "Paste a link" }).click();
  await page.getByLabel("The quote with all the itineraries").fill("https://example.com/quotes/both");
  for (const [n, name] of [[1, "Arenal"], [2, "Osa"]] as const) await page.locator(`#quote-name-${n}`).fill(name);
  await expect(page.getByRole("button", { name: "Send later" })).toBeVisible();
  await noSidewaysScroll(page);
  await page.getByRole("button", { name: "Create and email the advisor" }).click();
  await expect(page.getByText("The request was created")).toBeVisible({ timeout: 30_000 });
  const { data: created } = await db.from("hub_quote_requests").select("id, status").eq("title", `${TAG} by staff`);
  made.push(...created!.map((q) => q.id));
  expect(created, "one request, and the quote has not left").toMatchObject([{ status: "request" }]);
  const { id } = created![0];
  await page.goto(`/admin/quotes/${id}`);
  await expect(bar(page)).toContainText("Quote sent with 2 itineraries.");
  await bar(page).getByRole("button", { name: "Send now" }).click();
  await expect(bar(page)).toHaveCount(0);
  await expectStage(page, "quoted");
  expect(await emails(id)).toHaveLength(1);
});

test("the owner changes with one press, and the closed lines open", async ({ browser }) => {
  const id = await newRequest("side", "quoted");
  const page = await as(browser, ADMIN);
  await page.goto(`/admin/quotes/${id}`);
  await page.locator("[data-owner]").click();
  await page.getByRole("menuitem", { name: "Take it" }).click();
  await expect(page.locator("[data-owner]")).toContainText("You");
  for (const name of ["notes", "copy", "trip", "zoho"]) {
    await expect(page.locator(`[data-row="${name}"]`)).not.toHaveAttribute("open");
    await openRow(page, name);
    await expect(page.locator(`[data-row="${name}"]`)).toHaveAttribute("open");
  }
  await page.getByRole("button", { name: /^Help:/ }).first().click();
  await expect(page.getByText("Press a step to move the request there.")).toBeVisible();
});

for (const width of [320, 375])
  test(`on a phone of ${width} px the main action stays at the bottom`, async ({ browser }) => {
    test.setTimeout(120_000);
    const id = await newRequest(`phone ${width}`);
    const page = await as(browser, ADMIN, width);
    await page.goto(`/admin/quotes/${id}`);
    await noSidewaysScroll(page);
    const action = page.locator("[data-main-action]");
    const atBottom = async () => {
      const box = (await action.boundingBox())!;
      expect(Math.round(box.y + box.height)).toBe(800);
    };
    await atBottom();
    await page.mouse.wheel(0, 900);
    await atBottom();
    await page.getByRole("button", { name: "All steps" }).or(page.getByRole("button", { name: /All steps/ })).first().click();
    await expect(page.getByRole("list", { name: "Stages" }).getByRole("listitem")).toHaveCount(8);
    await action.getByRole("button", { name: "Send the quote" }).click();
    await page.getByRole("button", { name: "Add another itinerary" }).click();
    await noSidewaysScroll(page);
    await page.getByRole("button", { name: "Not now" }).click();
    await reply(page, "First");
    await reply(page, "Second");
    await expect(bar(page)).toContainText("2 changes made.");
    await noSidewaysScroll(page);
    await bar(page).getByRole("button", { name: "Undo", exact: true }).click();
    await bar(page).getByRole("button", { name: /^Undo ?: Reply: “First”/ }).click();
    await expect(page.locator("[data-held-message]")).toHaveCount(1);
    await expect(page.getByLabel(/^Reply to/)).toHaveValue("First");
  });

import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { adminClient } from "./admin-client";
import { MAILPIT, signIn, uniqueEmail } from "./helpers";

/**
 * Quote emails as one thread, and answers that arrive in the reservations mailbox
 * (docs/QUOTES.md, "Email"). A stand-in for Zoho Mail runs here on port 4599, so the
 * Hub must be started with the values in docs/QUOTES.md, "Checking it locally";
 * otherwise this file is skipped. No real mailbox is ever read.
 */
const PORT = 4599;
const cron = (job: string) => fetch(`http://localhost:3000/api/cron/${job}`, { headers: { authorization: `Bearer ${process.env.E2E_CRON_SECRET}` } });
const db = adminClient();
const inbox: { messageId: string; receivedTime: string; subject: string; fromAddress: string; raw: string }[] = [];
const tag = randomUUID().slice(0, 8);
const supplier = uniqueEmail("supplier");
let zoho: Server;
let quote: { id: number; title: string; email_mark: string };
let subject = "";
let hubSender = "";
let n = 0;

function arrive(from: string, subjectLine: string, body: string, headers: string[] = [], file?: { name: string; text: string }) {
  const id = `${Date.now()}${++n}`;
  const text = file
    ? `Content-Type: multipart/mixed; boundary="b"\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\n${body}\r\n--b\r\nContent-Type: text/plain; name="${file.name}"\r\nContent-Disposition: attachment; filename="${file.name}"\r\n\r\n${file.text}\r\n--b--`
    : `Content-Type: text/plain; charset=utf-8\r\n\r\n${body}`;
  const raw = [`From: ${from}`, `Subject: ${subjectLine}`, `Message-ID: <${tag}-${n}@agency.test>`, ...headers, "MIME-Version: 1.0", text].join("\r\n");
  inbox.unshift({ messageId: id, receivedTime: String(Date.now()), subject: subjectLine, fromAddress: from, raw });
  return id;
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  zoho = createServer((req, res) => {
    const url = new URL(req.url!, "http://x");
    const send = (data: unknown) => res.setHeader("content-type", "application/json").end(JSON.stringify(data));
    if (url.pathname === "/oauth/v2/token") return send({ access_token: "t", expires_in: 3600 });
    // The Hub may only read.
    if (req.method !== "GET") return res.writeHead(405).end();
    if (url.pathname === "/api/accounts") return send({ data: [{ accountId: "9", primaryEmailAddress: "other@travelxm.test" }, { accountId: "1", primaryEmailAddress: "reservations@travelxm.test" }] });
    if (url.pathname === "/api/accounts/1/folders") return send({ data: [{ folderId: "2", folderType: "Inbox" }] });
    if (url.pathname === "/api/accounts/1/messages/view") return send({ data: inbox.map((m) => ({ ...m, raw: undefined })) });
    const mail = inbox.find((m) => url.pathname === `/api/accounts/1/messages/${m.messageId}/originalmessage`);
    return mail ? send({ data: { content: mail.raw } }) : res.writeHead(404).end("{}");
  });
  await new Promise<void>((done) => zoho.listen(PORT, done));
  const run = process.env.E2E_CRON_SECRET ? await (await cron("mailbox")).json() : { configured: false };
  test.skip(!run.configured, "The Hub was not started with the stand-in mailbox");

  const { data: advisor } = await db.from("profiles").select("id").eq("email", "agent@travelxm.test").single();
  const { data, error } = await db.from("hub_quote_requests").insert({ agent_id: advisor!.id, client_key: randomUUID(), title: `E2E thread ${tag}`, adults: 2 }).select("id, title, email_mark").single();
  if (error) throw error;
  quote = data;
});

test.afterAll(async () => {
  await db.from("hub_inbound_emails").delete().in("zoho_id", inbox.map((m) => m.messageId));
  if (quote) {
    await db.from("hub_email_outbox").delete().eq("payload->>href", `/quotes/${quote.id}`);
    await db.from("hub_notifications").delete().like("href", `%/quotes/${quote.id}`);
    await db.from("hub_quote_requests").delete().eq("id", quote.id);
  }
  await new Promise((done) => zoho.close(done));
});

test("every email of a request shares one subject and one thread, and asks to reply to reservations", async () => {
  const { data: advisor } = await db.from("profiles").select("id").eq("email", "agent@travelxm.test").single();
  const { error } = await db.from("hub_email_outbox").insert(["Your quote is ready", "TravelXM replied to your quote request"].map((heading) => ({ user_id: advisor!.id, to_email: "agent@travelxm.test", kind: "quote", subject: heading, payload: { heading, body: tag, href: `/quotes/${quote.id}`, copies: false } })));
  expect(error).toBeNull();
  expect((await cron("outbox")).ok).toBe(true);

  subject = `Request #${quote.id} · ${quote.title}`;
  let found: { ID: string }[] = [];
  await expect.poll(async () => (found = ((await (await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`subject:"${quote.title}"`)}`)).json()) as { messages: { ID: string }[] }).messages).length).toBe(2);
  for (const { ID } of found) {
    const headers = (await (await fetch(`${MAILPIT}/message/${ID}/headers`)).json()) as Record<string, string[]>;
    const message = (await (await fetch(`${MAILPIT}/message/${ID}`)).json()) as { Subject: string; Text: string; From: { Address: string } };
    hubSender = message.From.Address;
    expect(message.Subject).toBe(subject);
    expect(message.Text).toContain("reply to this email");
    expect(headers.References[0]).toContain(`hub-thread-${quote.email_mark}@`);
    expect(headers["Reply-To"][0]).toContain("reservations@travelxm.test");
  }
});

test("an answer by email joins the conversation; the rest waits for a person or is left out", async () => {
  const marks = [`References: <hub-thread-${quote.email_mark}@localhost>`];
  arrive("Sarah Mitchell <agent@travelxm.test>", `Re: ${subject}`, `Two rooms, please. ${tag}\r\n\r\nOn Mon, Dec 28, 2026 at 9:00 AM TravelXM <hub@travelxm.test> wrote:\r\n\r\n> Your quote is ready`, marks, { name: "passport.txt", text: "copy" });
  arrive("Sarah Mitchell <agent@travelxm.test>", `Automatic reply: ${subject}`, "I am away", [...marks, "Auto-Submitted: auto-replied"]);
  arrive(`Someone <${uniqueEmail("stranger")}>`, `Re: ${subject}`, `I am not on this request ${tag}`, marks);
  arrive("Sarah Mitchell <agent@travelxm.test>", `New trip ${tag}`, "A family of four in July");
  arrive(`Hotel Arenal <${supplier}>`, `Net rates ${tag}`, "Net 120 a night");
  arrive("News <news@shop.test>", `Sale ${tag}`, "Buy now", ["List-Unsubscribe: <mailto:x@shop.test>"]);
  // Written to sales@, a group reservations is in: it arrives with the marks of a mailing list.
  arrive("Sarah Mitchell <agent@travelxm.test>", `To sales ${tag}`, "Can you quote a wedding?", ["List-Id: <sales.travelxm.test>", "Precedence: list"]);
  // The Hub's own alert to the team lands in the same inbox.
  arrive(`TravelXM Agents Hub <${hubSender}>`, `New quote request · Request #${quote.id}`, "Sarah asked for a quote.", ["List-Id: <sales.travelxm.test>"]);
  const run = await (await cron("mailbox")).json();
  expect(run).toMatchObject({ configured: true, read: 8, placed: 1 });
  // Looking again reads nothing twice.
  expect(await (await cron("mailbox")).json()).toMatchObject({ read: 0, placed: 0 });

  const { data: messages } = await db.from("hub_quote_messages").select("body, via_email, files:hub_quote_files(name)").eq("quote_id", quote.id).eq("kind", "message");
  expect(messages).toEqual([{ body: `Two rooms, please. ${tag}`, via_email: true, files: [{ name: "passport.txt" }] }]);
  const { data: rows } = await db.from("hub_inbound_emails").select("state, subject").in("zoho_id", inbox.map((m) => m.messageId));
  expect(rows!.map((r) => r.state).sort()).toEqual(["assign", "assign", "assign", "assign", "ignored", "ignored", "ignored", "placed"]);

  // The answer is already in the team's inbox: a line in the bell, and no second email.
  const { count: emails } = await db.from("hub_email_outbox").select("id", { count: "exact", head: true }).eq("payload->>href", `/admin/quotes/${quote.id}`);
  expect(emails).toBe(0);
  const { count: bells } = await db.from("hub_notifications").select("id", { count: "exact", head: true }).eq("href", `/admin/quotes/${quote.id}`);
  expect(bells).toBeGreaterThan(0);
});

test("the team sees the emailed answer, its file and the full email", async ({ page }) => {
  await signIn(page, "admin@travelxm.test");
  await page.goto(`/admin/quotes/${quote.id}`);
  const answer = page.getByRole("listitem").filter({ hasText: `Two rooms, please. ${tag}` });
  await expect(answer).toContainText("sent by email");
  const file = await page.request.get((await answer.getByRole("link", { name: /passport\.txt/ }).getAttribute("href"))!);
  expect(await file.text()).toContain("copy");
  expect(file.headers()["content-disposition"]).toContain("attachment");
  await answer.getByRole("button", { name: "See the full email" }).click();
  await expect(page.getByRole("dialog")).toContainText("Your quote is ready");
});

test("staff assign an email, take one off the list and bring it back", async ({ page }) => {
  await signIn(page, "admin@travelxm.test");
  await page.goto("/admin/quotes");
  await page.getByRole("link", { name: /Emails to assign/ }).click();
  const stranger = page.locator("[data-email]").filter({ hasText: `not on this request ${tag}` });
  await expect(stranger).toContainText("neither the advisor nor someone in copy");
  await stranger.getByRole("button", { name: `Add to Request #${quote.id}` }).click();
  await expect(page.getByText("as a private note")).toBeVisible();
  await expect(stranger).toHaveCount(0);

  await page.getByRole("link", { name: /Everything else/ }).click();
  const hotel = page.locator("[data-email]").filter({ hasText: `Net rates ${tag}` });
  await hotel.getByRole("button", { name: "Not about a request" }).click();
  await expect(hotel).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(hotel).toHaveCount(1);
  await hotel.getByRole("button", { name: "Add to a request" }).click();
  await page.getByLabel("Find the request").fill(quote.title);
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("button", { name: new RegExp(`^Add to Request #${quote.id},`) }).click();
  await expect(hotel).toHaveCount(0);

  // The advisor sees their own answer, and nothing the hotel or the stranger wrote.
  await page.context().clearCookies();
  await signIn(page, "agent@travelxm.test");
  await page.goto(`/quotes/${quote.id}`);
  await expect(page.getByText(`Two rooms, please. ${tag}`)).toBeVisible();
  await expect(page.getByText("Net 120")).toHaveCount(0);
  await expect(page.getByText("not on this request")).toHaveCount(0);
});

test("a request made from an email has its sender and text filled in, and answers in the same thread", async ({ page }) => {
  await signIn(page, "admin@travelxm.test");
  await page.goto("/admin/quotes/emails");
  await page.locator("[data-email]").filter({ hasText: `New trip ${tag}` }).getByRole("link", { name: "Create a request" }).click();
  await expect(page.locator("[data-lookup=hub]")).toBeVisible();
  await expect(page.locator("#notes")).toHaveValue(new RegExp(`New trip ${tag}[\\s\\S]*family of four`));
  await page.getByRole("button", { name: /^Create/ }).last().click();
  await expect(page.getByText("The request was created")).toBeVisible();
  const { data: email } = await db.from("hub_inbound_emails").select("state, quote_id, message_id").eq("subject", `New trip ${tag}`).single();
  const { data: made } = await db.from("hub_quote_requests").select("email_subject, email_reply_to").eq("id", email!.quote_id!).single();
  expect(made).toEqual({ email_subject: `Re: New trip ${tag}`, email_reply_to: email!.message_id });
  await db.from("hub_quote_requests").delete().eq("id", email!.quote_id!);
});

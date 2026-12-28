import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import type { Browser, Page } from "@playwright/test";
import { adminClient, userClient } from "./admin-client";
import { PASSWORD, costaRicaDay, holdMinutes, signIn, uniqueEmail } from "./helpers";

/**
 * What the staff workday specs share: a colleague of the quotes desk made for
 * the run (so nobody's own board and choices are touched), an advisor with
 * their own agency, and requests in every state. clean() removes all of it.
 */
export const SHOTS = process.env.WORKDAY_SHOTS ?? "";
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY - 60_000).toISOString();

export type Workday = Awaited<ReturnType<typeof makeWorkday>>;

export async function makeWorkday() {
  const db = adminClient();
  const tag = Date.now().toString(36);
  const users: string[] = [];
  const roles: string[] = [];
  const quotes: number[] = [];
  const must = async <T,>(what: string, q: PromiseLike<{ data: T; error: { message: string } | null }>) => {
    const { data, error } = await q;
    if (error) throw new Error(`${what}: ${error.message}`);
    return data;
  };
  const person = async (first: string, last: string, profile: Record<string, unknown>) => {
    const email = uniqueEmail(`workday.${first.toLowerCase()}`);
    const { data, error } = await db.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { first_name: first, last_name: last } });
    if (error || !data.user) throw new Error(`Could not create ${first}: ${error?.message}`);
    users.push(data.user.id);
    await must(first, db.from("profiles").update(profile).eq("id", data.user.id));
    return { id: data.user.id, email, name: `${first} ${last}` };
  };
  const role = async (name: string, permissions: Record<string, string[]>) => {
    const { id } = (await must(name, db.from("hub_roles").insert({ name: `${name} ${tag}`, permissions }).select("id").single())) as { id: string };
    roles.push(id);
    return { role: "content_manager", hub_role_id: id };
  };

  const staff = await person("Dana", `Desk${tag}`, { role: "admin" });
  const colleague = await person("Robin", `Rows${tag}`, { role: "admin" });
  const advisor = await person("Marisol", `Vega${tag}`, { company: `Sunrise Trips ${tag}` });
  await must("verified", db.from("agent_verifications").upsert({ user_id: advisor.id, status: "approved", answers: { company: `Sunrise Trips ${tag}` }, reviewed_at: new Date().toISOString() }));
  const asAdvisor = await userClient(advisor.email, PASSWORD);

  /** A request of the test advisor. `set` is written on it, `quote` adds a sent quote. */
  const request = async (name: string, set: Record<string, unknown> = {}, more: { quote?: Record<string, unknown>; owner?: string } = {}) => {
    const { data, error } = await asAdvisor.rpc("create_hub_quote", { p: { title: `${name} ${tag}`, adults: 2 }, p_client_key: randomUUID() });
    if (error) throw new Error(`Could not create "${name}": ${error.message}`);
    const { id } = data as { id: number };
    quotes.push(id);
    if (more.quote) await must("quote", db.from("hub_quote_proposals").insert({ quote_id: id, version: 1, provider: "link", url: "https://example.com/quote", total_price: 4250, ...more.quote }));
    if (Object.keys(set).length) await must(name, db.from("hub_quote_requests").update(set).eq("id", id));
    if (more.owner) await must("owner", db.from("hub_quote_owners").upsert({ quote_id: id, owner_id: more.owner }));
    return { id, title: `${name} ${tag}` };
  };
  const answered = { staff_unread: false, first_answered_at: ago(6) };

  return {
    db,
    tag,
    staff,
    colleague,
    advisor,
    request,
    person,
    role,
    /** One request for each list of My day, and one for each column of the board. */
    async requests() {
      return {
        fresh: await request("Arenal family week", { waiting_since: ago(4) }),
        mine: await request("Monteverde honeymoon", { waiting_since: ago(1) }, { owner: staff.id }),
        theirs: await request("Papagayo golf trip", {}, { owner: colleague.id }),
        replied: await request("Manuel Antonio reunion", { status: "renegotiating", first_answered_at: ago(3) }, { owner: staff.id, quote: {} }),
        expiring: await request("Tortuguero for two", { ...answered, status: "quoted" }, { owner: staff.id, quote: { valid_until: costaRicaDay(2) } }),
        expired: await request("Osa hiking week", { ...answered, status: "quoted" }, { quote: { valid_until: costaRicaDay(-4) } }),
        accepted: await request("Tamarindo surf group", { ...answered, status: "accepted" }, { owner: staff.id, quote: { total_price: 12800 } }),
      };
    },
    row: async (id: number) => (await db.from("hub_quote_requests").select("status").eq("id", id).single()).data!,
    held: async (id: number) => (await db.from("hub_quote_held").select("kind, state").eq("quote_id", id).order("id")).data!,
    async clean() {
      await holdMinutes(5);
      for (const id of quotes)
        for (const href of [`/quotes/${id}`, `/admin/quotes/${id}`]) {
          await db.from("hub_email_outbox").delete().eq("payload->>href", href);
          await db.from("hub_notifications").delete().eq("href", href);
        }
      if (quotes.length) await db.from("hub_quote_requests").delete().in("id", quotes);
      await db.from("hub_saved_replies").delete().like("title", `%${tag}%`);
      for (const id of users) await db.auth.admin.deleteUser(id);
      if (roles.length) await db.from("hub_roles").delete().in("id", roles);
      const { count } = await db.from("hub_quote_requests").select("id", { count: "exact", head: true }).like("title", `%${tag}%`);
      if (count) throw new Error(`${count} requests of this run were left behind`);
    },
  };
}

export async function as(browser: Browser, email: string, viewport = { width: 1440, height: 900 }): Promise<Page> {
  const page = await (await browser.newContext({ viewport })).newPage();
  await signIn(page, email);
  return page;
}

export const shot = async (page: Page, name: string, fullPage = true) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  if (fullPage) await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage });
};

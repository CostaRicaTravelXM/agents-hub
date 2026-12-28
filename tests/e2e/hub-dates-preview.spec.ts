import { expect, test } from "@playwright/test";
import { adminClient, userClient } from "./admin-client";
import { PASSWORD, costaRicaDay, signIn, openFold } from "./helpers";

/**
 * Offers and FAM trips follow the calendar in Costa Rica, not UTC: an offer is
 * on show from the start of its first day to the end of its last day there, and
 * a trip leaves the advisors' list once its start date has passed. Each test
 * makes its own rows and removes them, so it works with any catalog.
 */
const AGENT = "agent@travelxm.test";
const ADMIN = "admin@travelxm.test";

test.describe("offers follow Costa Rica dates", () => {
  const stamp = Date.now();
  const db = adminClient();
  const name = (k: string) => `E2E dates ${k} ${stamp}`;
  const slug = (k: string) => `e2e-dates-${k}-${stamp}`;
  const rows = [
    { k: "ends-today", valid_from: null, valid_until: costaRicaDay(0), shown: true },
    { k: "ended-yesterday", valid_from: null, valid_until: costaRicaDay(-1), shown: false },
    { k: "starts-tomorrow", valid_from: costaRicaDay(1), valid_until: null, shown: false },
    { k: "starts-today", valid_from: costaRicaDay(0), valid_until: null, shown: true },
    { k: "running", valid_from: costaRicaDay(-1), valid_until: costaRicaDay(1), shown: true },
    { k: "starts-next-week", valid_from: costaRicaDay(7), valid_until: costaRicaDay(14), shown: false },
  ];
  const ids = new Map<string, string>();

  test.beforeAll(async () => {
    const { data, error } = await db
      .from("hub_offers")
      .insert(rows.map((r) => ({ slug: slug(r.k), title: name(r.k), status: "published", valid_from: r.valid_from, valid_until: r.valid_until, file_key: `documents/offers/${slug(r.k)}.pdf`, file_name: "offer.pdf", sort_order: -1 })))
      .select("id, slug");
    expect(error).toBeNull();
    for (const r of rows) ids.set(r.k, data!.find((d) => d.slug === slug(r.k))!.id);
  });
  test.afterAll(async () => {
    await db.from("hub_offers").delete().like("slug", `e2e-dates-%-${stamp}`);
  });

  test("the list, the page and Home show an offer from its first day to the end of its last day", async ({ page }) => {
    await signIn(page, AGENT);
    await page.goto("/offers");
    await expect(page.getByRole("heading", { name: "Current Offers" })).toBeVisible();
    for (const r of rows) {
      await expect(page.getByRole("heading", { name: name(r.k) }), `${r.k} on the list`).toHaveCount(r.shown ? 1 : 0);
    }
    for (const r of rows) {
      await page.goto(`/offers/${slug(r.k)}`);
      await expect(page.getByRole("heading", { level: 1 }), `${r.k} page`).toHaveText(r.shown ? name(r.k) : "Off the map");
    }
    // Home counts the same offers the list shows.
    const { count } = await (await userClient(AGENT, PASSWORD)).from("hub_offers").select("id", { count: "exact", head: true });
    await page.goto("/dashboard");
    await expect(page.getByRole("link", { name: /Current Offers/ }).filter({ hasText: `${count} offers` }).first()).toBeVisible();
  });

  test("the database gives advisors the same offers, and staff all of them", async () => {
    const mine = (data: { slug: string }[] | null) => (data ?? []).map((d) => d.slug).filter((s) => s.endsWith(`-${stamp}`)).sort();
    const agent = await userClient(AGENT, PASSWORD);
    const seen = await agent.from("hub_offers").select("slug");
    expect(mine(seen.data)).toEqual(rows.filter((r) => r.shown).map((r) => slug(r.k)).sort());
    const staff = await userClient(ADMIN, PASSWORD);
    const all = await staff.from("hub_offers").select("slug");
    expect(mine(all.data)).toEqual(rows.map((r) => slug(r.k)).sort());
  });

  test("the file of an offer opens only while advisors can see the offer", async ({ page }) => {
    await signIn(page, AGENT);
    for (const r of rows) {
      const res = await page.request.get(`/api/hub/offers/${ids.get(r.k)}/file`, { maxRedirects: 0 });
      expect(res.status(), r.k).toBe(307);
      const location = res.headers()["location"];
      if (r.shown) expect(location, r.k).toMatch(/X-Amz-Signature=/);
      else expect(location, r.k).toMatch(/\/offers$/);
    }
  });

  test("staff still open the file of an offer that has not started", async ({ page }) => {
    await signIn(page, ADMIN);
    const res = await page.request.get(`/api/hub/offers/${ids.get("starts-tomorrow")}/file`, { maxRedirects: 0 });
    expect(res.headers()["location"]).toMatch(/X-Amz-Signature=/);
  });
});

test.describe("FAM trips follow their start date", () => {
  const stamp = Date.now();
  const db = adminClient();
  const name = (k: string) => `E2E trip ${k} ${stamp}`;
  const slug = (k: string) => `e2e-trip-${k}-${stamp}`;
  const trip = (k: string, starts_on: string | null, extra: Record<string, unknown> = {}) => ({
    slug: slug(k),
    title: name(k),
    timing_label: null,
    starts_on,
    nights: 5,
    audience: "open",
    summary: "A test departure made by the e2e suite.",
    status: "published",
    sort_order: 500,
    ...extra,
  });

  test.beforeAll(async () => {
    const { error } = await db.from("hub_fam_trips").insert([
      trip("past", costaRicaDay(-1)),
      trip("today", costaRicaDay(0)),
      // Later date but an earlier place in the manual order: the date wins.
      trip("later", costaRicaDay(3), { sort_order: -5, audience: "groups" }),
      trip("sooner", costaRicaDay(2), { sort_order: 900 }),
    ]);
    expect(error).toBeNull();
  });
  test.afterAll(async () => {
    await db.from("hub_fam_trips").delete().like("slug", `e2e-trip-%-${stamp}`);
  });

  test("dated trips come first, soonest first, and a trip that has started leaves the list", async ({ page }) => {
    await signIn(page, AGENT);
    await page.goto("/fam-trips");
    const cards = page.getByRole("link", { name: /View trip/ });
    await expect(cards.first()).toBeVisible();
    const titles = await page.getByRole("main").getByRole("heading", { level: 2 }).allInnerTexts();
    expect(titles.slice(0, 3)).toEqual([name("today"), name("sooner"), name("later")]);
    expect(titles).not.toContain(name("past"));

    // The list shows exactly the trips the database lets an advisor read.
    const { count } = await (await userClient(AGENT, PASSWORD)).from("hub_fam_trips").select("id", { count: "exact", head: true });
    await expect(cards).toHaveCount(count!);
    const { count: live } = await db
      .from("hub_fam_trips")
      .select("id", { count: "exact", head: true })
      .eq("status", "published")
      .or(`starts_on.is.null,starts_on.gte.${costaRicaDay(0)}`);
    expect(count).toBe(live);

    await page.goto(`/fam-trips/${slug("past")}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Off the map");
    await page.goto(`/fam-trips/${slug("today")}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name("today"));
  });

  test("Home shows the soonest trips first and marks a group trip", async ({ page }) => {
    await signIn(page, AGENT);
    await page.goto("/dashboard");
    const rail = page.getByRole("region", { name: "FAM trips" }).getByRole("listitem");
    await expect(rail.nth(0)).toContainText(name("today"));
    await expect(rail.nth(1)).toContainText(name("sooner"));
    await expect(rail.nth(2)).toContainText(name("later"));
    await expect(rail.nth(2)).toContainText("Group trip");
    await expect(rail.nth(1)).not.toContainText("Group trip");
  });

  test("staff still see a past trip in Admin, marked Past", async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto("/admin/fam-trips");
    const row = page.getByRole("listitem").filter({ hasText: name("past") });
    await expect(row).toContainText("Past");
    await expect(page.getByRole("listitem").filter({ hasText: name("today") })).not.toContainText("Past");
    await row.getByRole("link", { name: name("past") }).first().click();
    await expect(page.getByText("The day after, advisors no longer see the trip.")).toBeVisible();
    await expect(page.getByText("For sorting, once confirmed.")).toHaveCount(0);
  });
});

test("saving a trip's groups keeps the old ones when the new ones cannot be saved", async ({ page }) => {
  const stamp = Date.now();
  const db = adminClient();
  const { data: groups, error: gErr } = await db
    .from("groups")
    .insert([{ name: `E2E keep ${stamp}` }, { name: `E2E gone ${stamp}` }])
    .select("id, name");
  expect(gErr).toBeNull();
  const keep = groups!.find((g) => g.name.startsWith("E2E keep"))!;
  const gone = groups!.find((g) => g.name.startsWith("E2E gone"))!;
  const { data: trip, error } = await db
    .from("hub_fam_trips")
    .insert({ slug: `e2e-atomic-${stamp}`, title: `E2E atomic ${stamp}`, nights: 4, summary: "A group trip made by the e2e suite.", audience: "groups", status: "draft", sort_order: 500 })
    .select("id")
    .single();
  expect(error).toBeNull();
  try {
    await db.from("hub_fam_trip_groups").insert({ fam_trip_id: trip!.id, group_id: keep.id });
    await signIn(page, ADMIN);
    await page.goto(`/admin/fam-trips/${trip!.id}`);
    await openFold(page);
    await expect(page.getByRole("checkbox", { name: new RegExp(keep.name) })).toBeChecked();
    await page.getByRole("checkbox", { name: new RegExp(gone.name) }).click();
    // Someone deletes the second group while the form is open: its link cannot be saved.
    await db.from("groups").delete().eq("id", gone.id);
    await page.getByRole("button", { name: "Save trip" }).click();
    await expect(page.getByText("Not saved").first()).toBeVisible();
    const { data: links } = await db.from("hub_fam_trip_groups").select("group_id").eq("fam_trip_id", trip!.id);
    expect(links?.map((l) => l.group_id)).toEqual([keep.id]);
  } finally {
    await db.from("hub_fam_trips").delete().eq("id", trip!.id);
    await db.from("groups").delete().in("id", [keep.id, gone.id]);
  }
});

test.describe("staff preview", () => {
  const stamp = Date.now();
  const db = adminClient();
  const BANNER = "Preview. Advisors cannot see this yet.";
  let offerDraft: string, offerFuture: string, offerLive: string, tripDraft: string;

  test.beforeAll(async () => {
    const { data: offers, error } = await db
      .from("hub_offers")
      .insert([
        { slug: `e2e-preview-draft-${stamp}`, title: `E2E preview draft ${stamp}`, status: "draft" },
        { slug: `e2e-preview-future-${stamp}`, title: `E2E preview future ${stamp}`, status: "published", valid_from: costaRicaDay(5) },
        { slug: `e2e-preview-live-${stamp}`, title: `E2E preview live ${stamp}`, status: "published" },
      ])
      .select("id, slug");
    expect(error).toBeNull();
    const id = (k: string) => offers!.find((o) => o.slug.includes(`-${k}-`))!.id;
    [offerDraft, offerFuture, offerLive] = [id("draft"), id("future"), id("live")];
    const { data: trip, error: tErr } = await db
      .from("hub_fam_trips")
      .insert({ slug: `e2e-preview-trip-${stamp}`, title: `E2E preview trip ${stamp}`, nights: 4, summary: "A draft trip made by the e2e suite.", status: "draft", sort_order: 500 })
      .select("id")
      .single();
    expect(tErr).toBeNull();
    tripDraft = trip!.id;
  });
  test.afterAll(async () => {
    await db.from("hub_offers").delete().like("slug", `e2e-preview-%-${stamp}`);
    await db.from("hub_fam_trips").delete().eq("id", tripDraft);
  });

  test("staff open a draft or not-yet-started offer and a draft trip from Admin, with a banner", async ({ page }) => {
    await signIn(page, ADMIN);
    for (const [id, title] of [
      [offerDraft, `E2E preview draft ${stamp}`],
      [offerFuture, `E2E preview future ${stamp}`],
    ]) {
      await page.goto(`/admin/offers/${id}`);
      const link = page.getByRole("link", { name: "Preview", exact: true });
      await expect(link).toHaveAttribute("href", /\/offers\/e2e-preview-.*\?preview=1$/);
      await page.goto((await link.getAttribute("href"))!);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(page.getByText(BANNER)).toBeVisible();
      // The menu is still there: this is the advisor page, inside the Hub.
      await expect(page.getByRole("navigation", { name: "Main" }).first()).toBeVisible();
    }
    // An offer advisors already see keeps "View as agent" and shows no banner.
    await page.goto(`/admin/offers/${offerLive}`);
    await expect(page.getByRole("link", { name: "Preview", exact: true })).toHaveCount(0);
    await page.goto((await page.getByRole("link", { name: "View as agent" }).getAttribute("href"))!);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`E2E preview live ${stamp}`);
    await expect(page.getByText(BANNER)).toHaveCount(0);

    await page.goto(`/admin/fam-trips/${tripDraft}`);
    const link = page.getByRole("link", { name: "Preview", exact: true });
    await expect(link).toHaveAttribute("href", `/fam-trips/e2e-preview-trip-${stamp}?preview=1`);
    await page.goto((await link.getAttribute("href"))!);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`E2E preview trip ${stamp}`);
    await expect(page.getByText(BANNER)).toBeVisible();
  });

  test("an advisor gets not-found on the same addresses", async ({ page }) => {
    await signIn(page, AGENT);
    for (const path of [`/offers/e2e-preview-draft-${stamp}?preview=1`, `/offers/e2e-preview-future-${stamp}?preview=1`, `/fam-trips/e2e-preview-trip-${stamp}?preview=1`]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }), path).toHaveText("Off the map");
    }
  });

  test("staff without the Offers permission get not-found too", async ({ page }) => {
    const service = adminClient();
    const email = `preview.${stamp}@e2e.test`;
    const { data: created, error } = await service.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { first_name: "Pia", last_name: "Preview", hub_signup: true } });
    expect(error).toBeNull();
    const { data: role } = await service.from("hub_roles").insert({ name: `E2E books only ${stamp}`, permissions: { books: ["read"] } }).select("id").single();
    try {
      await service.from("profiles").update({ role: "content_manager", hub_role_id: role!.id }).eq("id", created.user!.id);
      await signIn(page, email);
      await page.goto(`/offers/e2e-preview-draft-${stamp}?preview=1`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Off the map");
      await page.goto(`/fam-trips/e2e-preview-trip-${stamp}?preview=1`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Off the map");
    } finally {
      await service.auth.admin.deleteUser(created.user!.id);
      await service.from("hub_roles").delete().eq("id", role!.id);
    }
  });
});

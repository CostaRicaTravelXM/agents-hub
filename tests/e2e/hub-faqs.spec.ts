import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { adminClient } from "./admin-client";
import { PASSWORD, signIn } from "./helpers";

const AGENT = "agent@travelxm.test";
const ADMIN = "admin@travelxm.test";

const db = adminClient();

const CATEGORIES = ["For agents", "Packing", "Travel insurance", "Quotes and booking", "Payments and deposits", "Cancellations and changes", "On the trip", "FAM trips"];

async function categoryId(slug: string) {
  const { data, error } = await db.from("hub_faq_categories").select("id").eq("slug", slug).single();
  expect(error).toBeNull();
  return data!.id as string;
}

/** The button that opens a question, by its text. */
const question = (page: Page, name: string) => page.locator("main h3").getByRole("button", { name, exact: true });

test.describe("FAQs for advisors", () => {
  test("the sidebar leads to FAQs with its categories, seeded questions and the caution note", async ({ page }) => {
    await signIn(page, AGENT);
    await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "FAQs", exact: true }).click();
    await expect(page).toHaveURL(/\/faqs$/);
    await expect(page.getByRole("heading", { level: 1, name: "FAQs" })).toBeVisible();

    const chips = page.getByRole("group", { name: "Category" });
    for (const name of ["All questions", ...CATEGORIES]) await expect(chips.getByRole("button", { name, exact: true })).toBeVisible();
    await expect(chips.getByRole("button", { name: "All questions" })).toHaveAttribute("aria-pressed", "true");

    for (const name of CATEGORIES) await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
    for (const q of [
      "What commission does TravelXM pay?",
      "How is commission paid?",
      "What is the single most important packing advice for Costa Rica?",
      "What health items should go in the carry-on?",
      "Does TravelXM sell or include travel insurance?",
      "What should advisors do if a client declines insurance?",
      "Is my commission already included in the price you quote?",
      "What do you need from me to prepare a quote?",
      "How do my clients pay?",
      "What is the cancellation policy?",
      "How does the rainy season affect the daily schedule?",
      "How does a FAM trip get confirmed?",
    ]) {
      await expect(question(page, q)).toBeVisible();
    }
    // The 17 first questions and the 31 published ones from the support mailbox are there.
    expect(await page.locator("main h3 button[aria-expanded]").count()).toBeGreaterThanOrEqual(48);
    // The five that still wait for a confirmed answer are drafts: advisors do not see them.
    for (const q of ["What is the payment schedule?", "How long is a quoted price valid?", "How much does a FAM trip cost, and can I pay in instalments?"]) await expect(question(page, q)).toHaveCount(0);
    await expect(page.locator("main").getByText("DRAFT:")).toHaveCount(0);

    // The caution is shown once while every category is on screen, with a real link.
    const note = page.getByRole("note").filter({ hasText: "Entry rules and insurance terms change." });
    await expect(note).toHaveCount(1);
    await expect(note.getByRole("link", { name: /travel\.state\.gov/ })).toHaveAttribute("href", "https://travel.state.gov");

    // One category on its own keeps its note and hides the others' questions.
    await chips.getByRole("button", { name: "Travel insurance" }).click();
    await expect(page.getByRole("note").filter({ hasText: "Entry rules and insurance terms change." })).toBeVisible();
    await expect(question(page, "Is travel insurance required to enter Costa Rica?")).toBeVisible();
    await expect(question(page, "What commission does TravelXM pay?")).toHaveCount(0);
    await chips.getByRole("button", { name: "For agents" }).click();
    await expect(page.getByRole("note")).toHaveCount(0);
    await expect(question(page, "What commission does TravelXM pay?")).toBeVisible();
  });

  test("search narrows the questions as you type and explains an empty result", async ({ page }) => {
    await signIn(page, AGENT);
    await page.goto("/faqs");
    const search = page.getByLabel("Search the questions and answers");
    // The word is only in an answer, not in any question.
    await search.fill("zip-lock");
    await expect(question(page, "Do clients need rain gear?")).toBeVisible();
    await expect(question(page, "What footwear works best?")).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "1 question matches “zip-lock”." })).toBeVisible();

    // Accents and capitals do not matter.
    await search.fill("JIMENEZ");
    await expect(question(page, "Are there luggage limits on domestic flights?")).toBeVisible();

    await search.fill("qwertyzzz");
    await expect(page.getByText("No questions match “qwertyzzz”")).toBeVisible();
    await expect(page.locator("main h3 button[aria-expanded]")).toHaveCount(0);
    await page.getByRole("button", { name: "Clear search", exact: true }).last().click();
    await expect(search).toHaveValue("");
    await expect(question(page, "What footwear works best?")).toBeVisible();

    // Inside one category, the empty state offers the matches found elsewhere.
    await page.getByRole("group", { name: "Category" }).getByRole("button", { name: "For agents" }).click();
    await search.fill("swimsuits");
    await expect(page.getByText("No questions match “swimsuits” in For agents")).toBeVisible();
    await page.getByRole("button", { name: "Search all questions" }).click();
    await expect(question(page, "What clothing should clients bring?")).toBeVisible();
  });

  test("an answer opens and closes with the keyboard, and Copy answer copies plain text", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await signIn(page, AGENT);
    await page.goto("/faqs");
    const q = question(page, "What coverage should clients look for?");
    const panel = page.getByRole("region", { name: "What coverage should clients look for?" });
    await expect(q).toHaveAttribute("aria-expanded", "false");
    await expect(panel).toBeHidden();

    await q.focus();
    await page.keyboard.press("Enter");
    await expect(q).toHaveAttribute("aria-expanded", "true");
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("listitem")).toHaveCount(6);
    await expect(panel.getByRole("listitem").first()).toHaveText("Emergency medical, with high limits");
    await expect(panel.getByText("As a rough guide, comprehensive policies often cost about 4% to 8% of the trip price")).toBeVisible();

    // Tab goes into the open answer; the next question stays closed.
    await page.keyboard.press("Tab");
    await expect(panel.getByRole("button", { name: "Copy answer" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(panel.getByRole("button", { name: "Copied" })).toBeVisible();
    // Windows hands the clipboard back with its own line endings.
    const copied = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n");
    expect(copied).toContain("• Emergency medical, with high limits\n• Medical evacuation and repatriation");
    expect(copied).toContain("\n\nAs a rough guide, comprehensive policies often cost about 4% to 8% of the trip price");
    expect(copied).not.toContain("<");

    await q.focus();
    await page.keyboard.press("Space");
    await expect(q).toHaveAttribute("aria-expanded", "false");
    await expect(panel).toBeHidden();
  });

  test("an unpublished question is hidden until it is published", async ({ page }) => {
    const text = `E2E draft question ${Date.now()}?`;
    const { data, error } = await db
      .from("hub_faqs")
      .insert({ category_id: await categoryId("packing"), question: text, answer: "Draft answer.", status: "draft", sort_order: 900 })
      .select("id")
      .single();
    expect(error).toBeNull();
    try {
      await signIn(page, AGENT);
      await page.goto("/faqs");
      await expect(question(page, "Do clients need rain gear?")).toBeVisible();
      await expect(page.getByText(text)).toHaveCount(0);
      await page.getByLabel("Search the questions and answers").fill("E2E draft question");
      await expect(page.getByText("No questions match “E2E draft question”")).toBeVisible();

      for (const status of ["archived", "published"] as const) {
        expect((await db.from("hub_faqs").update({ status }).eq("id", data!.id)).error).toBeNull();
        await page.goto("/faqs");
        await expect(question(page, "Do clients need rain gear?")).toBeVisible();
        await expect(question(page, text)).toHaveCount(status === "published" ? 1 : 0);
      }
    } finally {
      await db.from("hub_faqs").delete().eq("id", data!.id);
    }
  });

  test("on a phone, FAQs is in the More sheet and nothing is wider than the screen", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await signIn(page, AGENT);
    await page.goto("/dashboard");
    await page.getByRole("navigation", { name: "Main" }).last().getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "More" }).getByRole("link", { name: /FAQs/ }).click();
    await expect(page).toHaveURL(/\/faqs$/);
    const q = question(page, "Which documents should clients carry?");
    await q.click();
    await expect(page.getByRole("region", { name: "Which documents should clients carry?" }).getByRole("button", { name: "Copy answer" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    // Every control is at least 44px tall.
    for (const el of [q, page.getByRole("group", { name: "Category" }).getByRole("button", { name: "Packing" }), page.getByLabel("Search the questions and answers")]) {
      expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe("FAQs in Admin", () => {
  test("an admin adds, edits, unpublishes and deletes a question, and the advisor sees each change", async ({ page, browser }) => {
    const stamp = Date.now();
    const text = `E2E can clients bring drones ${stamp}?`;
    const context = await browser.newContext();
    const advisor = await context.newPage();
    try {
      await signIn(advisor, AGENT);
      await signIn(page, ADMIN);
      await page.goto("/admin");
      await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "FAQs", exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: "FAQs" })).toBeVisible();
      await expect(page.getByRole("link", { name: "What commission does TravelXM pay?", exact: true })).toBeVisible();

      // Create, starting from the Packing filter so the category is already chosen.
      await page.getByRole("group", { name: "Filter by category" }).getByRole("link", { name: "Packing" }).click();
      await expect(page).toHaveURL(/category=packing/);
      await page.getByRole("link", { name: "New question" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "New question" })).toBeVisible();
      await expect(page.locator("#faq-category")).toHaveValue(await categoryId("packing"));
      // Validation keeps what was typed.
      await page.getByLabel("Question").fill(text);
      await page.getByRole("button", { name: "Create question" }).click();
      await expect(page.getByRole("alert").filter({ hasText: "Write the answer" })).toBeVisible();
      await expect(page.getByLabel("Question")).toHaveValue(text);
      await page.getByLabel("Answer").fill("Drones need a permit.\n\n- Register it first\n- <b>Never</b> fly in national parks");
      // The preview shows a list, and HTML stays text.
      const preview = page.getByRole("region", { name: "Preview" });
      await expect(preview.getByRole("listitem")).toHaveCount(2);
      await expect(preview.getByText("<b>Never</b> fly in national parks")).toBeVisible();
      await page.getByLabel("Status").selectOption("published");
      await page.getByRole("button", { name: "Create question" }).click();
      await expect(page).toHaveURL(/\/admin\/faqs\/[0-9a-f-]{36}$/);

      await advisor.goto("/faqs");
      await question(advisor, text).click();
      const panel = advisor.getByRole("region", { name: text });
      await expect(panel.getByText("Drones need a permit.")).toBeVisible();
      await expect(panel.getByText("<b>Never</b> fly in national parks")).toBeVisible();
      await expect(panel.locator("b")).toHaveCount(0);

      // Edit: the advisor gets the new wording.
      await page.getByLabel("Answer").fill("Drones are not allowed in national parks.");
      await page.getByRole("button", { name: "Save question" }).click();
      await expect(page.getByText("Question saved")).toBeVisible();
      await advisor.goto("/faqs");
      await question(advisor, text).click();
      await expect(advisor.getByRole("region", { name: text }).getByText("Drones are not allowed in national parks.")).toBeVisible();
      await expect(advisor.getByText("Drones need a permit.")).toHaveCount(0);

      // The same question twice in one category is refused in plain words.
      await page.goto("/admin/faqs/new?category=packing");
      await page.getByLabel("Question").fill(text);
      await page.getByLabel("Answer").fill("Again.");
      await page.getByRole("button", { name: "Create question" }).click();
      await expect(page.getByRole("alert").filter({ hasText: "That question is already in this category." })).toBeVisible();

      // The list finds it by a word of its answer; Unpublish hides it from the advisor.
      await page.goto("/admin/faqs");
      await page.getByRole("searchbox", { name: "Search questions and answers" }).fill(`drones ${stamp}`);
      await page.getByRole("button", { name: "Search", exact: true }).click();
      await expect(page).toHaveURL(/q=drones/);
      await expect(page.getByRole("listitem").filter({ hasText: text })).toHaveCount(1);
      await expect(page.getByText("1 question", { exact: true })).toBeVisible();
      await expect(page.getByText("Clear the search to change the order.")).toBeVisible();
      await page.getByRole("button", { name: `Unpublish: ${text}` }).click();
      await expect(page.getByRole("button", { name: `Publish: ${text}` })).toBeVisible();
      await advisor.goto("/faqs");
      await expect(question(advisor, "Do clients need rain gear?")).toBeVisible();
      await expect(advisor.getByText(text)).toHaveCount(0);

      // Delete from its page.
      await page.getByRole("link", { name: text, exact: true }).click();
      await page.getByRole("button", { name: "Delete" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
      await expect(page).toHaveURL(/\/admin\/faqs$/);
      expect((await db.from("hub_faqs").select("id").eq("question", text)).data).toEqual([]);
    } finally {
      await db.from("hub_faqs").delete().eq("question", text);
      await context.close();
    }
  });

  test("categories are managed by the team, and Up and Down change the order advisors see", async ({ page, browser }) => {
    const stamp = Date.now();
    const name = `E2E Visas ${stamp}`;
    const context = await browser.newContext();
    const advisor = await context.newPage();
    try {
      await signIn(advisor, AGENT);
      await signIn(page, ADMIN);
      await page.goto("/admin/faqs");
      await page.locator("main").getByRole("link", { name: "Categories", exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: "FAQ categories" })).toBeVisible();
      await page.getByRole("button", { name: "New category" }).click();
      const sheet = page.getByRole("dialog", { name: "New category" });
      await sheet.getByLabel("Name").fill(name);
      await sheet.getByLabel("Note above the questions").fill("Visa rules change. Check https://travel.state.gov first.");
      await sheet.getByRole("button", { name: "Add category" }).click();
      const row = page.getByRole("listitem").filter({ hasText: name });
      await expect(row).toBeVisible();
      await expect(row.getByText("0 questions")).toBeVisible();
      // New categories go last.
      await expect(row.getByRole("button", { name: `Move down: ${name}` })).toBeDisabled();

      const { data: cat } = await db.from("hub_faq_categories").select("id, slug").eq("name", name).single();
      expect(cat!.slug).toBe(`e2e-visas-${stamp}`);

      // An empty category is not offered to advisors.
      await advisor.goto("/faqs");
      await expect(advisor.getByRole("group", { name: "Category" }).getByRole("button", { name })).toHaveCount(0);

      const first = `E2E first visa question ${stamp}?`;
      const second = `E2E second visa question ${stamp}?`;
      expect(
        (
          await db.from("hub_faqs").insert([
            { category_id: cat!.id, question: first, answer: "One.", status: "published", sort_order: 0 },
            { category_id: cat!.id, question: second, answer: "Two.", status: "published", sort_order: 1 },
          ])
        ).error,
      ).toBeNull();

      await page.goto(`/admin/faqs?category=${cat!.slug}`);
      const rows = page.locator("main ul > li");
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toContainText(first);
      await expect(page.getByRole("button", { name: `Move up: ${first}` })).toBeDisabled();
      await expect(page.getByRole("button", { name: `Move down: ${second}` })).toBeDisabled();
      await page.getByRole("button", { name: `Move down: ${first}` }).click();
      await expect(rows.nth(0)).toContainText(second);
      await expect(page.getByRole("button", { name: `Move up: ${second}` })).toBeDisabled();

      await advisor.goto(`/faqs?category=${cat!.slug}`);
      await expect(advisor.getByRole("group", { name: "Category" }).getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
      await expect(advisor.getByRole("note").getByRole("link", { name: "travel.state.gov" })).toBeVisible();
      const shown = advisor.locator("main h3 button[aria-expanded]");
      await expect(shown).toHaveCount(2);
      await expect(shown.nth(0)).toHaveText(second);
      await expect(shown.nth(1)).toHaveText(first);

      // A category with questions cannot be deleted; an empty one can.
      await page.goto("/admin/faqs/categories");
      await expect(row.getByText("2 questions")).toBeVisible();
      await row.getByRole("button", { name: `Delete: ${name}` }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
      await expect(page.getByText(/still has 2 questions/).first()).toBeVisible();
      expect((await db.from("hub_faq_categories").select("id").eq("id", cat!.id)).data).toHaveLength(1);

      // Rename it: the slug, and so any link to it, stays.
      await db.from("hub_faqs").delete().eq("category_id", cat!.id);
      await page.reload();
      await row.getByRole("button", { name: `Edit: ${name}` }).click();
      const edit = page.getByRole("dialog", { name: `Edit ${name}` });
      await edit.getByLabel("Name").fill(`${name} renamed`);
      await edit.getByRole("button", { name: "Save category" }).click();
      await expect(page.getByText("Category saved")).toBeVisible();
      expect((await db.from("hub_faq_categories").select("slug, name").eq("id", cat!.id).single()).data).toEqual({ slug: cat!.slug, name: `${name} renamed` });

      const renamed = page.getByRole("listitem").filter({ hasText: `${name} renamed` });
      await renamed.getByRole("button", { name: `Delete: ${name} renamed` }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
      await expect(page.getByText("Category deleted")).toBeVisible();
      expect((await db.from("hub_faq_categories").select("id").eq("id", cat!.id)).data).toEqual([]);
    } finally {
      const { data: left } = await db.from("hub_faq_categories").select("id").like("name", `E2E Visas ${stamp}%`);
      for (const c of left ?? []) {
        await db.from("hub_faqs").delete().eq("category_id", c.id);
        await db.from("hub_faq_categories").delete().eq("id", c.id);
      }
      await context.close();
    }
  });

  test("the admin list is paged", async ({ page }) => {
    const stamp = Date.now();
    const { data: cat, error } = await db.from("hub_faq_categories").insert({ slug: `e2e-paging-${stamp}`, name: `E2E Paging ${stamp}`, sort_order: 999 }).select("id, slug").single();
    expect(error).toBeNull();
    try {
      const rows = Array.from({ length: 27 }, (_, i) => ({ category_id: cat!.id, question: `E2E paging question ${String(i + 1).padStart(2, "0")} ${stamp}?`, answer: "Answer.", status: "draft" as const, sort_order: i }));
      expect((await db.from("hub_faqs").insert(rows)).error).toBeNull();
      await signIn(page, ADMIN);
      await page.goto(`/admin/faqs?category=${cat!.slug}`);
      await expect(page.getByText("Showing 1–25 of 27 questions")).toBeVisible();
      await expect(page.locator("main ul > li")).toHaveCount(25);
      await expect(page.locator("main ul > li").first()).toContainText("question 01");
      await page.getByRole("link", { name: "Next" }).click();
      await expect(page).toHaveURL(new RegExp(`category=${cat!.slug}&page=2`));
      await expect(page.getByText("Showing 26–27 of 27 questions")).toBeVisible();
      await expect(page.locator("main ul > li")).toHaveCount(2);
      // The last one on the last page is the end of its category.
      await expect(page.getByRole("button", { name: /Move down: E2E paging question 27/ })).toBeDisabled();
      await expect(page.getByRole("button", { name: /Move up: E2E paging question 27/ })).toBeEnabled();
    } finally {
      await db.from("hub_faqs").delete().eq("category_id", cat!.id);
      await db.from("hub_faq_categories").delete().eq("id", cat!.id);
    }
  });

  test("an advisor cannot reach /admin/faqs or write through the API; the content team can", async ({ page, browser }) => {
    await signIn(page, AGENT);
    for (const path of ["/admin/faqs", "/admin/faqs/new", "/admin/faqs/categories"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/dashboard/);
    }

    // The database refuses too, whatever the browser sends.
    const env = readFileSync(".env.local", "utf8");
    const read = (name: string) => process.env[name] ?? env.match(new RegExp(`^${name}=(.*?)\r?$`, "m"))?.[1] ?? "";
    const asAgent = createClient(read("NEXT_PUBLIC_SUPABASE_URL"), read("NEXT_PUBLIC_SUPABASE_ANON_KEY"), { auth: { persistSession: false } });
    expect((await asAgent.auth.signInWithPassword({ email: AGENT, password: PASSWORD })).error).toBeNull();
    const packing = await categoryId("packing");
    const text = `E2E forbidden question ${Date.now()}?`;
    const draft = await db.from("hub_faqs").insert({ category_id: packing, question: text, answer: "Hidden.", status: "draft" }).select("id").single();
    expect(draft.error).toBeNull();
    try {
      expect((await asAgent.from("hub_faqs").insert({ category_id: packing, question: `${text} 2`, answer: "x", status: "published" })).error).not.toBeNull();
      expect((await asAgent.from("hub_faq_categories").insert({ slug: `e2e-nope-${Date.now()}`, name: "Nope" })).error).not.toBeNull();
      expect((await asAgent.from("hub_faqs").select("id").eq("id", draft.data!.id)).data).toEqual([]);
      const { data: seeded } = await asAgent.from("hub_faqs").select("id, answer").eq("question", "What commission does TravelXM pay?").single();
      expect(seeded!.answer).toBe("TravelXM pays a 15% commission on the total sale amount.");
      await asAgent.from("hub_faqs").update({ answer: "Hacked" }).eq("id", seeded!.id);
      await asAgent.from("hub_faqs").delete().eq("id", seeded!.id);
      expect((await db.from("hub_faqs").select("answer").eq("id", seeded!.id).single()).data!.answer).toBe("TravelXM pays a 15% commission on the total sale amount.");
      const anon = createClient(read("NEXT_PUBLIC_SUPABASE_URL"), read("NEXT_PUBLIC_SUPABASE_ANON_KEY"), { auth: { persistSession: false } });
      expect((await anon.from("hub_faqs").select("id")).data ?? []).toEqual([]);
    } finally {
      await db.from("hub_faqs").delete().like("question", `${text}%`);
      await asAgent.auth.signOut();
    }

    // Signed out, the page asks to sign in.
    const fresh = await browser.newContext();
    const visitor = await fresh.newPage();
    await visitor.goto("/faqs");
    await expect(visitor).toHaveURL(/\/login\?next=%2Ffaqs/);

    // The built-in content manager looks after FAQs.
    await signIn(visitor, "content@travelxm.test");
    await visitor.goto("/admin/faqs");
    await expect(visitor.getByRole("heading", { level: 1, name: "FAQs" })).toBeVisible();
    await expect(visitor.getByRole("link", { name: "New question" })).toBeVisible();
    await fresh.close();
  });
});

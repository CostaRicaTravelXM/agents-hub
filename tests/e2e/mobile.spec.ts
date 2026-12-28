import { devices, expect, test, type Browser } from "@playwright/test";
import { signIn } from "./helpers";
import { courses } from "../../scripts/seed-content.mts";

const first = courses[0];

test("mobile app shell: no top bar, five tabs, the More sheet and the course content sheet", async ({ page }) => {
  await signIn(page, "agent@travelxm.test");
  const tabs = page.getByRole("navigation", { name: "Main" });
  await expect(page.getByRole("banner")).toHaveCount(0);
  for (const label of ["Home", "Learn", "Trips", "Profile"]) {
    await expect(tabs.getByRole("link", { name: label })).toBeVisible();
  }
  const more = tabs.getByRole("button", { name: "More" });
  await expect(more).toBeVisible();
  for (const el of [more, tabs.getByRole("link", { name: "Home" })]) {
    const box = await el.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }

  await more.click();
  const sheet = page.getByRole("dialog", { name: "More" });
  await expect(sheet).toBeVisible();
  const books = sheet.getByRole("link", { name: /Books/ });
  const tile = await books.boundingBox();
  expect(tile?.height ?? 0).toBeGreaterThanOrEqual(44);
  await books.click();
  await expect(page).toHaveURL(/\/books/);
  await expect(sheet).toBeHidden();

  await tabs.getByRole("link", { name: "Learn" }).click();
  await expect(page.getByRole("heading", { name: "Masterclasses", exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Learning" }).getByRole("link", { name: "Progress" }).click();
  await expect(page.getByRole("heading", { name: "Progress", exact: true })).toBeVisible();

  await page.goto(`/courses/${first.slug}`);
  await page.getByRole("link", { name: /Continue learning/ }).click();
  await page.getByRole("button", { name: "Course content" }).click();
  await expect(page.getByRole("dialog", { name: "Course content" })).toBeVisible();
});

test("mobile profile: the tab opens the profile and signing out is there", async ({ page }) => {
  await signIn(page, "agent@travelxm.test");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Profile" }).click();
  await expect(page).toHaveURL(/\/profile/);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
});

test("mobile FAM trip: the interest button is visible without scrolling", async ({ page }) => {
  await signIn(page, "agent@travelxm.test");
  await page.goto("/fam-trips/wellness");
  await expect(page.getByRole("link", { name: /Register interest/ }).first()).toBeInViewport();
});

/**
 * The interest form on a phone: the frame fits the screen above the tab bar and
 * the whole form scrolls inside it with a finger, down to Submit.
 *
 * By default the form is a stand-in served by the test in place of Zoho's page:
 * the same height as the real FAM form at 320px, the same 300px minimum width,
 * and the same too-short height message Zoho sends. Nothing leaves the machine.
 * E2E_LIVE_ZOHO=1 runs the same checks against the real form over the internet
 * (every POST to Zoho is blocked, so no lead is ever sent).
 *
 * The page is opened at device scale 1. With the Pixel 7 scale (2.625) Chrome
 * gives a cross-site frame a viewport divided by that scale (a 288px-wide frame
 * reports 110px inside), which is the emulator's doing, not what a phone shows:
 * the form then renders 2.6 times too long and Submit looks out of reach.
 */
const STAND_IN_FORM = `<!doctype html>
<html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Stand-in form</title>
<style>
  html, body { margin: 0; font: 16px/1.4 system-ui, sans-serif; }
  form { min-width: 300px; box-sizing: border-box; padding: 20px; }
  .block { height: 150px; margin-bottom: 16px; border: 1px solid #bbb; border-radius: 8px; display: grid; place-items: center; }
  button { width: 100%; height: 42px; margin-bottom: 26px; }
</style></head>
<body><form onsubmit="return false">
  ${Array.from({ length: 12 }, (_, i) => `<div class="block">Field ${i + 1}</div>`).join("")}
  <button type="submit">Submit</button>
</form>
<script>
  // Zoho reports its height to the page, and reports it short.
  parent.postMessage("FAMTRIPS2027|" + (document.documentElement.scrollHeight - 400), "*");
</script></body></html>`;

async function interestFormScrollsToSubmit(browser: Browser, live: boolean) {
  const context = await browser.newContext({ ...devices["Pixel 7"], deviceScaleFactor: 1, baseURL: test.info().project.use.baseURL });
  try {
    if (live) {
      await context.route(/zoho/, (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
    } else {
      await context.route(/zoho/, (route) => {
        const req = route.request();
        const isForm = req.method() === "GET" && req.resourceType() === "document" && new URL(req.url()).hostname === "forms.zohopublic.com";
        return isForm ? route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: STAND_IN_FORM }) : route.abort();
      });
    }
    const page = await context.newPage();
    await signIn(page, "agent@travelxm.test");
    const cdp = await context.newCDPSession(page);
    const swipe = async (x: number, from: number, to: number) => {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: from }] });
      for (let i = 1; i <= 12; i++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: from + ((to - from) * i) / 12 }] });
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(350);
    };

    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto("/fam-trips/wellness/interest");
      const frame = page.locator("iframe");
      const submit = page.frameLocator("iframe").getByRole("button", { name: "Submit" });
      await expect(submit).toBeAttached({ timeout: 30_000 });
      const navTop = (await page.getByRole("navigation", { name: "Main" }).boundingBox())!.y;
      // Zoho under-reports the form's height, so a frame sized from it hid the end of the
      // form (Submit included) in a strip that only scrolled from inside the frame. On
      // phones the frame fits the screen and the whole form scrolls inside it.
      const box = (await frame.boundingBox())!;
      expect(box.height, `frame fits the screen at ${width}px`).toBeLessThanOrEqual(navTop);
      // The form is never narrower than 300px, so the frame must not be either:
      // a narrower frame makes the form slide sideways under the finger.
      expect(box.width, `frame is wide enough for the form at ${width}px`).toBeGreaterThanOrEqual(300);
      expect(box.x + box.width, `frame stays on screen at ${width}px`).toBeLessThanOrEqual(width);

      let visible = false;
      for (let i = 0; i < 30 && !visible; i++) {
        const now = (await frame.boundingBox())!;
        const top = Math.max(now.y + 20, 40);
        const bottom = Math.min(now.y + now.height - 20, navTop - 20);
        // Start inside the form while it is on screen, like a finger would.
        if (bottom - top > 120) await swipe(width / 2, bottom, top);
        else await swipe(width / 2, navTop - 40, 60);
        const s = await submit.boundingBox();
        visible = Boolean(s && s.y >= 0 && s.y + s.height <= navTop);
      }
      expect(visible, `Submit reachable at ${width}px`).toBe(true);
    }
  } finally {
    await context.close();
  }
}

test("the interest form fits the screen and scrolls to Submit with a finger on small phones", async ({ browser }) => {
  await interestFormScrollsToSubmit(browser, false);
});

test("the live Zoho form does the same (E2E_LIVE_ZOHO=1, needs the internet)", async ({ browser }) => {
  test.skip(!process.env.E2E_LIVE_ZOHO, "Set E2E_LIVE_ZOHO=1 to check the real Zoho form over the internet.");
  await interestFormScrollsToSubmit(browser, true);
});

import { test, expect, type Page } from "@playwright/test";
import { Client } from "pg";

/** The simpler menu (ROADMAP item 84): pages taken out of it, and every way back to them. The account's choice is cleared after each test. */
const main = (page: Page) => page.locator("main");
const nav = (page: Page) => page.getByRole("navigation", { name: "Primary" });
const editor = (page: Page) => page.getByRole("dialog", { name: "Edit your menu" });
const palette = (page: Page) => page.getByRole("dialog", { name: "Command palette" });
/** Another spec may have left something due in the shared account, and then the link also says so: "Tasks 2 due". */
const link = (page: Page, name: string) => nav(page).getByRole("link", { name: new RegExp(`^${name}(\\s*\\d+\\s*due)?$`) });

async function sql(statement: string, params: unknown[] = []) {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(statement, params)).rows as Record<string, unknown>[];
  } finally {
    await client.end();
  }
}
let userId = "";
const store = (pages: string[]) => sql(`UPDATE "UserProfile" SET "hiddenPages" = $2 WHERE "userId" = $1`, [userId, pages]);
const stored = async () => (await sql(`SELECT "hiddenPages" FROM "UserProfile" WHERE "userId" = $1`, [userId]))[0].hiddenPages;

test.beforeEach(async () => {
  userId = String((await sql(`SELECT "id" FROM "User" WHERE "email" LIKE 'e2e-%' ORDER BY "createdAt" DESC LIMIT 1`))[0].id);
});
test.afterEach(() => store([]));

async function openEditor(page: Page) {
  // Pressed again until the page listens: a press before React has loaded does nothing.
  await expect(async () => {
    await page.getByRole("button", { name: /^Edit menu/ }).click({ timeout: 1000 });
    await expect(editor(page)).toBeVisible({ timeout: 500 });
  }).toPass();
}

test("unticking pages changes the menu at once, and it is still so after a reload", async ({ page }) => {
  await page.goto("/");
  await openEditor(page);
  await expect(editor(page).getByRole("checkbox", { name: "Today" })).toHaveCount(0);
  await expect(editor(page).getByRole("checkbox", { name: "Settings" })).toHaveCount(0);
  // Three quick ticks: each save sends the whole list, so none may undo another.
  for (const name of ["Canvas", "Stats", "Trash"]) await editor(page).getByRole("checkbox", { name }).uncheck();
  await expect(page.locator("aside").getByText("Canvas", { exact: true })).toHaveCount(0);
  await expect(editor(page).getByRole("status")).toContainText("16 of 19 pages shown");
  await expect.poll(stored).toEqual(["/canvas", "/stats", "/trash"]);
  await editor(page).getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: /^Edit menu/ })).toBeFocused();
  await page.reload();
  await expect(link(page, "Notes")).toBeVisible();
  for (const name of ["Canvas", "Stats", "Trash"]) await expect(link(page, name)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit menu 3 hidden" })).toBeVisible();
});

test("the quick buttons: essentials, everything, and the pages with nothing in them", async ({ page }) => {
  await page.goto("/");
  await openEditor(page);
  await editor(page).getByRole("button", { name: "Only the essentials" }).click();
  await expect(editor(page).getByRole("status")).toContainText("Only the essentials are shown. 6 of 19 pages shown");
  await editor(page).getByRole("button", { name: "Show all" }).click();
  await expect(editor(page).getByRole("status")).toContainText("19 of 19 pages shown");
  await expect(editor(page).getByRole("button", { name: "Show all" })).toHaveCount(0);

  // The shared account may hold anything by now, so the page says which are empty and the button has to agree.
  const marked = await editor(page).locator("label", { hasText: "nothing in it yet" }).count();
  test.skip(marked === 0, "nothing is empty in this account");
  await editor(page).getByRole("button", { name: /^Hide the .*empty pages?$/ }).click();
  await expect(editor(page).getByRole("status")).toContainText(`${19 - marked} of 19 pages shown`);
  await expect(editor(page).getByRole("button", { name: /empty page/ })).toHaveCount(0);
});

test("a hidden page opens from the palette, is listed while open, and can be kept", async ({ page }) => {
  await store(["/goals", "/canvas"]);
  await page.goto("/");
  await expect(link(page, "Goals")).toHaveCount(0);
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await expect(palette(page)).toBeVisible({ timeout: 500 });
  }).toPass();
  await palette(page).getByLabel("Search or jump to").fill("goal");
  await palette(page).getByRole("button", { name: /Goals.*not in your menu/ }).click();
  await expect(page).toHaveURL(/\/goals$/);
  await expect(link(page, "Goals")).toHaveAttribute("aria-current", "page");
  await main(page).getByRole("button", { name: "Keep it in the menu" }).click();
  await expect(main(page).getByText("Goals is back in your menu.")).toBeFocused();
  await expect.poll(stored).toEqual(["/canvas"]);
  await link(page, "Tasks").click();
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(link(page, "Goals")).toBeVisible();
});

test("a visit does not put a page back, and its keyboard shortcut still works", async ({ page }) => {
  await store(["/goals"]);
  await page.goto("/tasks");
  await expect(async () => {
    await page.keyboard.press("g");
    await page.keyboard.press("g");
    await expect(page).toHaveURL(/\/goals$/, { timeout: 1500 });
  }).toPass();
  await expect(main(page)).toContainText("This page is not in your menu.");
  await link(page, "Tasks").click();
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(link(page, "Goals")).toHaveCount(0);
});

test("the palette opens from inside the editor, which makes room for it", async ({ page }) => {
  await page.goto("/");
  await openEditor(page);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(editor(page)).toBeHidden();
  await expect(palette(page).getByLabel("Search or jump to")).toBeFocused();
  for (const name of ["Courses", "Audit trail", "Plan my week", "Assistant", "Settings"]) await expect(palette(page).getByRole("button", { name: new RegExp(name) })).toBeAttached();
});

test("a save that does not arrive puts the menu back and says so", async ({ page }) => {
  await page.goto("/");
  await openEditor(page);
  await page.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  await editor(page).getByRole("checkbox", { name: "Canvas" }).click();
  await expect(editor(page).getByRole("alert")).toContainText("your menu was not changed");
  await expect(editor(page).getByRole("checkbox", { name: "Canvas" })).toBeChecked();
  await expect(editor(page).getByRole("status")).toContainText("19 of 19");
  expect(await stored()).toEqual([]);
});

test("on a phone: the next page moves into the bar, and the button at the top finds the hidden one", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await store(["/collections", "/canvas"]);
  await page.goto("/");
  await expect(async () => {
    // Not a click at its place: the development badge of `next dev` covers it there.
    await page.getByRole("button", { name: "More", exact: true }).focus();
    await page.getByRole("button", { name: "More", exact: true }).dispatchEvent("click");
    await expect(page.getByRole("dialog", { name: "More" })).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.getByRole("button", { name: /^Edit menu/ }).click();
  await editor(page).getByRole("checkbox", { name: "Calendar" }).uncheck();
  await expect(page.locator("nav[data-chrome] a")).toHaveText([/Today/, /Notes/, /Tasks/, /Search/]);
  const [sheet, bar] = [await editor(page).boundingBox(), await page.locator("nav[data-chrome]").boundingBox()];
  expect(sheet!.y + sheet!.height, "the bar stays in sight").toBeLessThanOrEqual(bar!.y + 1);
  await editor(page).getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "More", exact: true })).toBeFocused();

  await page.getByRole("button", { name: "Find anything" }).click();
  await palette(page).getByLabel("Search or jump to").fill("calen");
  await palette(page).getByRole("button", { name: /Calendar.*not in your menu/ }).click();
  await expect(page).toHaveURL(/\/calendar/);
  await expect(main(page).getByRole("button", { name: "Keep it in the menu" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

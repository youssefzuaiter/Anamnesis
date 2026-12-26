import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";

/** The app's own page for a page that fails (ROADMAP item 79). An event whose date is not a date makes its own page fail and nothing else. */
async function sql(statement: string, params: unknown[] = []) {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(statement, params)).rows;
  } finally {
    await client.end();
  }
}
const TITLE = "Broken date event";
let id: string;
test.beforeEach(async () => {
  id = randomUUID();
  await sql(
    `INSERT INTO "Event" ("id","userId","title","startTime","endTime","updatedAt") SELECT $1, "id", $3, 'infinity', 'infinity', now() FROM "User" WHERE "email" = $2`,
    [id, readFileSync("tests/e2e/.auth/email.txt", "utf8").trim(), TITLE],
  );
});
test.afterEach(async () => {
  await sql(`DELETE FROM "Event" WHERE "id" = $1`, [id]);
});
const main = (page: Page) => page.locator("main");
const heading = (page: Page) => main(page).getByRole("heading", { level: 1, name: "Something went wrong" });

test("a page that fails says so inside the app, and Try again shows it once it works", async ({ page }) => {
  await page.goto(`/calendar/${id}`);
  await expect(heading(page)).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  await expect(main(page).getByRole("link", { name: "Go to Calendar" })).toHaveAttribute("href", "/calendar");
  await expect(main(page)).toContainText(/Reference: [\w@-]+\./);
  await expect(main(page)).not.toContainText(/RangeError|Invalid|prisma/i);

  const again = main(page).getByRole("button", { name: "Try again" });
  // Wait for the answer to the first try: repaired while it is on its way, the page would recover from that one.
  const answered = page.waitForResponse((response) => response.url().includes(id) && response.request().method() === "GET");
  await again.click();
  await (await answered).finished();
  await expect(again).toBeEnabled();
  await expect(heading(page)).toBeVisible();

  await sql(`UPDATE "Event" SET "startTime" = now(), "endTime" = now() + interval '1 hour' WHERE "id" = $1`, [id]);
  await again.click();
  await expect(main(page).locator('input[name="title"]')).toHaveValue(TITLE);
  await expect(heading(page)).toHaveCount(0);
});

test("it is in the chosen theme and fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => localStorage.setItem("anamnesis-theme", "light"));
  await page.goto("/notes");
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const normal = await background();
  await page.goto(`/calendar/${id}`);
  await expect(heading(page)).toBeVisible();
  expect(await background()).toBe(normal);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("a visitor who is not signed in is still sent to sign in, not shown a failure", async ({ browser }) => {
  const visitor = await (await browser.newContext({ storageState: { cookies: [], origins: [] } })).newPage();
  for (const path of ["/", "/notes", `/calendar/${id}`]) {
    await visitor.goto(path);
    await expect(visitor).toHaveURL(/\/login/);
  }
  await visitor.context().close();
});

test("a tab whose files are gone (the app was updated) offers to load the page again", async ({ page }) => {
  await page.goto("/notes");
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  const files = /_next\/static\/chunks/;
  await page.route(files, (route) => route.abort());
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Canvas" }).click();
  await expect(main(page).getByRole("heading", { name: "This page needs to load again" })).toBeVisible();
  await page.unroute(files);
  // The development server lays its own error window over the page, so the click is sent to the button itself.
  await main(page).getByRole("button", { name: "Load again" }).dispatchEvent("click");
  await expect(main(page).getByRole("heading", { level: 1, name: "Canvas" })).toBeVisible();
});

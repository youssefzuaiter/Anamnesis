import { expect, test, type Page } from "@playwright/test";

/** The app's own page for something that is not there. */
const MISSING = "00000000-0000-4000-8000-000000000000";
const main = (page: Page) => page.locator("main");
const heading = (page: Page) => main(page).getByRole("heading", { level: 1, name: "This page could not be found" });

test("a missing item says so inside the app and leads back to its own list", async ({ page }) => {
  for (const [path, label, href] of [
    [`/notes/${MISSING}`, "Go to Notes", "/notes"],
    [`/canvas/${MISSING}`, "Go to Canvas", "/canvas"],
    [`/collections/${MISSING}/edit`, "Go to Collections", "/collections"],
    [`/goals/${MISSING}`, "Go to Goals", "/goals"],
    [`/tasks/${MISSING}`, "Go to Tasks", "/tasks"],
  ]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(heading(page)).toBeVisible();
    await expect(main(page).getByRole("link", { name: label })).toHaveAttribute("href", href);
    await expect(main(page).getByRole("link", { name: "Open the trash" })).toHaveCount(/notes|goals|tasks/.test(href) ? 1 : 0);
    await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  }
  await main(page).getByRole("link", { name: "Go to Tasks" }).click();
  await expect(page).toHaveURL(/\/tasks$/);
});

test("an address that is not in the app offers Today, signed in or out", async ({ page, browser }) => {
  const signedOut = await (await browser.newContext({ storageState: { cookies: [], origins: [] } })).newPage();
  for (const visitor of [page, signedOut]) {
    const response = await visitor.goto("/nowhere/at/all");
    expect(response?.status()).toBe(404);
    await expect(heading(visitor)).toBeVisible();
    await expect(main(visitor).getByRole("link", { name: "Go to Today" })).toHaveAttribute("href", "/");
  }
  await signedOut.context().close();
});

test("its background is the chosen theme's, not the system's, and it fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => localStorage.setItem("anamnesis-theme", "light"));
  await page.goto("/notes");
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const normal = await background();
  for (const path of [`/notes/${MISSING}`, "/nowhere"]) {
    await page.goto(path);
    await expect(heading(page)).toBeVisible();
    expect(await background(), path).toBe(normal);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
});

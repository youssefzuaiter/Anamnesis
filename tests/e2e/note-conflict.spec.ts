import { test, expect, type Page } from "@playwright/test";

/** Saving a note that was changed somewhere else since it was opened (ROADMAP item 78). Two tabs stand for two devices. */
const main = (page: Page) => page.locator("main");
const content = (page: Page) => page.locator('textarea[name="content"]');
const warning = (page: Page) => page.getByRole("region", { name: "Changed somewhere else" });
const saveButton = (page: Page) => main(page).getByRole("button", { name: "Save changes" });
const saved = (page: Page) => expect(main(page).getByText("Saved and re-indexed.")).toBeVisible();

async function edit(page: Page) {
  await expect(async () => {
    await main(page).getByRole("button", { name: /^edit$/i }).click();
    await expect(content(page)).toBeVisible({ timeout: 500 });
  }).toPass();
}

/** The same note open in two editors; the other one has saved `theirs`. */
async function conflict(page: Page, mine: string, theirs: string) {
  await page.goto("/notes/new");
  await page.locator('input[name="title"]').fill(`Conflict ${Date.now()}`);
  await content(page).fill("First.");
  await main(page).getByRole("button", { name: "Create note" }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);
  const url = page.url();
  await edit(page);
  const other = await page.context().newPage();
  await other.goto(url);
  await edit(other);
  await content(other).fill(theirs);
  await saveButton(other).click();
  await saved(other);
  await content(page).fill(mine);
  await saveButton(page).click();
  await expect(warning(page)).toBeVisible();
  return { url, other };
}

test("a save over a newer version saves nothing and shows it; saving mine replaces it and keeps it in History", async ({ page }) => {
  const { url, other } = await conflict(page, "Mine.", "Theirs, newer.");
  await expect(warning(page)).toBeFocused();
  await expect(warning(page)).toContainText("Theirs, newer.");
  await expect(warning(page)).toContainText("Nothing was saved");
  await expect(content(page)).toHaveValue("Mine.");
  await other.goto(url);
  await expect(main(other)).toContainText("Theirs, newer.");

  // Pressing Save again is not an answer to the question.
  await saveButton(page).click();
  await expect(saveButton(page)).toBeEnabled();
  await expect(warning(page)).toBeVisible();

  await warning(page).getByRole("button", { name: "Save mine instead" }).click();
  await saved(page);
  await expect(warning(page)).toHaveCount(0);
  await page.goto(`${url}/history`);
  await expect(main(page).getByRole("listitem")).toHaveCount(2);
  await other.goto(url);
  await expect(main(other)).toContainText("Mine.");

  // The next ordinary save is ordinary again.
  await page.goto(url);
  await edit(page);
  await content(page).fill("Mine, continued.");
  await saveButton(page).click();
  await saved(page);
});

test("a third version that arrives while deciding is shown too, not overwritten", async ({ page }) => {
  const { other } = await conflict(page, "Mine.", "Second.");
  await content(other).fill("Third.");
  await saveButton(other).click();
  await saved(other);
  await warning(page).getByRole("button", { name: "Save mine instead" }).click();
  await expect(warning(page)).toContainText("Third.");
  await expect(content(page)).toHaveValue("Mine.");
});

test("using the newer version asks first, then edits from there", async ({ page }) => {
  await conflict(page, "Mine.", "Theirs.");
  page.once("dialog", (dialog) => void dialog.dismiss());
  await warning(page).getByRole("button", { name: "Use the newer version" }).click();
  await expect(content(page)).toHaveValue("Mine.");
  page.once("dialog", (dialog) => void dialog.accept());
  await warning(page).getByRole("button", { name: "Use the newer version" }).click();
  await expect(content(page)).toHaveValue("Theirs.");
  await expect(warning(page)).toHaveCount(0);
  await expect(main(page).getByText("Nothing was saved")).toHaveCount(0);
  await content(page).fill("Theirs, and more.");
  await saveButton(page).click();
  await saved(page);
});

test("on a phone the warning fits the screen, a long newer version included", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await conflict(page, "Mine.", `${"unbroken".repeat(40)}\n${"A line.\n".repeat(200)}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const box = await warning(page).boundingBox();
  expect(box!.height).toBeLessThan(700);
  for (const name of ["Save mine instead", "Use the newer version"]) expect((await warning(page).getByRole("button", { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

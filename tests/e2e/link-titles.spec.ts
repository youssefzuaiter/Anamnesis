import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { Client } from "pg";

/** Note titles offered while a `[[link]]` is typed in the note editor (ROADMAP item 80). */

const main = (page: Page) => page.locator("main");
const content = (page: Page) => main(page).getByLabel("Note content");
const menu = (page: Page) => page.getByRole("listbox", { name: "Notes to link to" });
const option = (page: Page, name: string) => menu(page).getByRole("option", { name });
const made: string[] = [];

async function sql(statement: string, params: unknown[] = []) {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(statement, params)).rows;
  } finally {
    await client.end();
  }
}

test.afterEach(async () => {
  if (made.length) await sql(`DELETE FROM "Note" WHERE "id" = ANY($1::text[])`, [made.splice(0)]);
});

/** Notes with these titles, the last one the most recently edited. */
async function notes(...titles: string[]) {
  const email = await readFile("tests/e2e/.auth/email.txt", "utf8");
  for (const [i, title] of titles.entries()) {
    const id = randomUUID();
    made.push(id);
    await sql(
      `INSERT INTO "Note" ("id", "userId", "title", "content", "updatedAt") SELECT $1, "id", $2, '', now() + $3 * interval '1 second' FROM "User" WHERE "email" = $4`,
      [id, title, i, email],
    );
  }
}

/** Opens the new-note form once React is there; typing before that is lost. */
async function openNew(page: Page, title: string) {
  await page.goto("/notes/new");
  const field = main(page).getByLabel("Note title");
  await expect(async () => {
    await field.fill(title);
    await expect(field).toHaveValue(title, { timeout: 500 });
    await content(page).fill("x");
    await content(page).fill("");
  }).toPass();
  await content(page).click();
}

/** A word no other note holds. */
const word = () => `Zq${Date.now().toString(36)}`;

test("[[ offers titles, the arrows and Enter pick one, and the saved note links to it", async ({ page }) => {
  const w = word();
  await notes(`${w} biology`, `${w} chemistry`);
  await openNew(page, `${w} host`);
  await page.keyboard.type(`See [[${w}`);
  await expect(menu(page).getByRole("option")).toHaveText([`${w} chemistry`, `${w} biology`]);
  await expect(option(page, `${w} chemistry`)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(option(page, `${w} biology`)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(content(page)).toHaveValue(`See [[${w} biology]]`);
  await expect(menu(page)).toBeHidden();
  await page.keyboard.type(" today");
  await expect(content(page)).toHaveValue(`See [[${w} biology]] today`);

  await main(page).getByRole("button", { name: "Create note" }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);
  made.push(page.url().split("/").pop() as string);
  await main(page).getByRole("link", { name: `${w} biology` }).first().click();
  await expect(main(page).getByRole("heading", { name: `${w} biology` })).toBeVisible();
});

test("a click picks a note and the text box keeps the focus", async ({ page }) => {
  const w = word();
  await notes(`${w} biology`);
  await openNew(page, `${w} host`);
  await page.keyboard.type(`![[${w}`);
  await option(page, `${w} biology`).click();
  await expect(content(page)).toBeFocused();
  await page.keyboard.type(".");
  await expect(content(page)).toHaveValue(`![[${w} biology]].`);
});

test("Escape puts the list away for that link only, and Enter is then a new line", async ({ page }) => {
  const w = word();
  await notes(`${w} biology`);
  await openNew(page, `${w} host`);
  await page.keyboard.type(`[[${w}`);
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
  await page.keyboard.type(" bio");
  await page.waitForTimeout(400);
  await expect(menu(page)).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(content(page)).toHaveValue(`[[${w} bio\n`);
  await page.keyboard.type(`[[${w}`);
  await expect(menu(page)).toBeVisible();
});

test("moving the caret through a link, a title that does not exist, and leaving the box show no list", async ({ page }) => {
  const w = word();
  await notes(`${w} biology`);
  await openNew(page, `${w} host`);
  await page.keyboard.type(`[[${w}`);
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(menu(page)).toBeHidden();
  await page.keyboard.press("End");
  await page.keyboard.type(" nothing like it");
  await page.waitForTimeout(400);
  await expect(menu(page)).toBeHidden();
  await content(page).fill("");
  await page.keyboard.type(`[[${w}`);
  await expect(menu(page)).toBeVisible();
  await main(page).getByLabel("Tags").focus();
  await expect(menu(page)).toBeHidden();
});

test("an existing note is not offered to itself", async ({ page }) => {
  const w = word();
  await notes(`${w} other`, `${w} self`);
  await page.goto(`/notes/${made[made.length - 1]}`);
  await main(page).getByRole("button", { name: "Edit", exact: true }).click();
  await content(page).click();
  await page.keyboard.type(`[[${w}`);
  await expect(menu(page).getByRole("option")).toHaveText([`${w} other`]);
});

for (const [name, size] of [["desktop", { width: 1280, height: 800 }], ["phone", { width: 375, height: 700 }]] as const) {
  test(`on a ${name} the list sits by the line being typed, inside the page, at the end of a long note too`, async ({ page }) => {
    await page.setViewportSize(size);
    const w = word();
    await notes(...Array.from({ length: 9 }, (_, i) => `${w} ${i} ${"a long title that has to wrap ".repeat(3)}`));
    await openNew(page, `${w} host`);
    await content(page).fill(Array.from({ length: 60 }, (_, i) => `Line ${i}`).join("\n") + "\n");
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(`${"words ".repeat(12)}[[${w}`);
    await expect(menu(page).getByRole("option")).toHaveCount(8);
    const box = (await menu(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(size.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    // Up from the first row is the last one, which has to be scrolled to.
    await page.keyboard.press("ArrowUp");
    await expect(menu(page).getByRole("option").last()).toBeInViewport({ ratio: 0.9 });
  });
}

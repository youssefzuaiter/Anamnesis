import { test, expect, type Page } from "@playwright/test";
import { Client } from "pg";

/**
 * The note editor's block menu, callouts, toggles and table editor (ROADMAP item 63).
 * Every block is Markdown written into the same text box, so what is checked is the
 * text that results and how the saved note reads.
 */

const main = (page: Page) => page.locator("main");
const content = (page: Page) => main(page).getByLabel("Note content");
const menu = (page: Page) => page.getByRole("listbox", { name: "Blocks" });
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

/** Opens the new-note form and types a title; typing before React has hydrated is lost, so it retries. */
async function openNew(page: Page, title: string) {
  await page.goto("/notes/new");
  const field = main(page).getByLabel("Note title");
  await expect(async () => {
    await field.fill(title);
    await expect(field).toHaveValue(title, { timeout: 500 });
    await content(page).fill("x");
    await content(page).fill("");
  }).toPass();
}

async function type(page: Page, text: string) {
  await content(page).click();
  await page.keyboard.type(text);
}

async function create(page: Page): Promise<string> {
  await main(page).getByRole("button", { name: "Create note" }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").pop() as string;
  made.push(id);
  return id;
}

test("typing / on an empty line opens the menu; a pick writes a callout and selects its text", async ({ page }) => {
  await openNew(page, "Blocks callout");
  await type(page, "/call");
  await expect(menu(page)).toBeVisible();
  await expect(menu(page).getByRole("option")).toHaveCount(4);

  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(menu(page)).toBeHidden();
  await expect(content(page)).toHaveValue("> [!note] Note\n> Write the aside here.\n");

  // The placeholder is selected, so typing replaces it.
  await page.keyboard.type("Check the date");
  await expect(content(page)).toHaveValue("> [!note] Note\n> Check the date\n");

  await create(page);
  const callout = main(page).locator('[data-callout="note"]');
  await expect(callout).toBeVisible();
  await expect(callout).toContainText("Note");
  await expect(callout).toContainText("Check the date");
  await expect(main(page).getByText("[!note]")).toHaveCount(0);
});

test("a word that matches nothing, a slash mid-line and Escape never insert a block", async ({ page }) => {
  await openNew(page, "Blocks none");
  await type(page, "/usr");
  await expect(menu(page)).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(content(page)).toHaveValue("/usr\n");

  await content(page).fill("");
  await type(page, "see a /b");
  await expect(menu(page)).toBeHidden();

  await content(page).fill("");
  await type(page, "/");
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
  await expect(content(page)).toHaveValue("/");
  // Escape did not leave the form or lose the text; typing on keeps going.
  await page.keyboard.type("x");
  await expect(content(page)).toHaveValue("/x");

  // Dismissed once, wanted again: clear the line and type a new slash.
  await content(page).fill("");
  await type(page, "/");
  await expect(menu(page)).toBeVisible();
});

test("a slash inside a fenced code block does not open the menu", async ({ page }) => {
  await openNew(page, "Blocks fence");
  await content(page).fill("```\n");
  await type(page, "/");
  await expect(menu(page)).toBeHidden();
});

test("Insert block: filter, pick a toggle, and the saved note folds", async ({ page }) => {
  await openNew(page, "Blocks toggle");
  await type(page, "Before");
  await main(page).getByRole("button", { name: "Insert block" }).click();
  const filter = page.getByLabel("Filter blocks");
  await expect(filter).toBeFocused();
  await filter.fill("toggle");
  await expect(menu(page).getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(content(page)).toHaveValue("Before\n\n> [!note]- Toggle title\n> The hidden text.\n");
  await expect(main(page).getByRole("button", { name: "Create note" })).toBeVisible();

  await create(page);
  const toggle = main(page).locator('details[data-callout="note"]');
  await expect(toggle).toBeVisible();
  await expect(toggle).not.toHaveAttribute("open", "");
  await expect(toggle.getByText("The hidden text.")).toBeHidden();
  await toggle.locator("summary").click();
  await expect(toggle.getByText("The hidden text.")).toBeVisible();
  await toggle.locator("summary").click();
  await expect(toggle.getByText("The hidden text.")).toBeHidden();
});

test("Insert block with nothing matching says so, and Escape returns to the text", async ({ page }) => {
  await openNew(page, "Blocks empty");
  await main(page).getByRole("button", { name: "Insert block" }).click();
  await page.getByLabel("Filter blocks").fill("zzzz");
  await expect(page.getByText("Nothing matches")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(content(page)).toHaveValue("");
  // Escape works with nothing listed, not only after the filter is cleared.
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Filter blocks")).toBeHidden();
  await expect(content(page)).toBeFocused();

  // Clicking back into the text also closes the menu, so a stale insertion point is never used.
  await main(page).getByRole("button", { name: "Insert block" }).click();
  await expect(page.getByLabel("Filter blocks")).toBeVisible();
  await content(page).click();
  await expect(page.getByLabel("Filter blocks")).toBeHidden();
});

test("the table editor inserts a table, edits it later, and a pipe in a cell survives", async ({ page }) => {
  await openNew(page, "Blocks table");
  await type(page, "Intro");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/tab");
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog", { name: "Insert table" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Row 1, column 1 (header)").fill("Model");
  await dialog.getByLabel("Row 2, column 1").fill("Base");
  await dialog.getByLabel("Row 2, column 2").fill("a|b");
  // Enter inside a cell must not save the note.
  await dialog.getByLabel("Row 2, column 2").press("Enter");
  await expect(page).toHaveURL(/\/notes\/new$/);
  await dialog.getByRole("button", { name: "Add column" }).click();
  await expect(dialog.getByLabel("Row 1, column 4 (header)")).toHaveValue("Column 4");
  await dialog.getByRole("button", { name: "Remove last column" }).click();
  await expect(dialog.getByLabel("Markdown of the table")).toContainText("a\\|b");
  await dialog.getByRole("button", { name: "Insert into note" }).click();
  await expect(dialog).toBeHidden();

  const written = "| Model | Column 2 | Column 3 |\n| --- | --- | --- |\n| Base | a\\|b |  |\n|  |  |  |";
  await expect(content(page)).toHaveValue(`Intro\n\n${written}\n`);

  // The caret is in the table, so it can be edited again; the text around it is untouched.
  const edit = main(page).getByRole("button", { name: "Edit this table" });
  await expect(edit).toBeVisible();
  await edit.click();
  const again = page.getByRole("dialog", { name: "Edit table" });
  await again.getByLabel("Row 3, column 1").fill("Big");
  await again.getByRole("button", { name: "Apply to note" }).click();
  await expect(content(page)).toHaveValue(`Intro\n\n${written.replace("|  |  |  |", "| Big |  |  |")}\n`);

  await create(page);
  const table = main(page).locator("table");
  await expect(table.getByRole("columnheader", { name: "Model" })).toBeVisible();
  await expect(table.getByRole("cell", { name: "a|b" })).toBeVisible();
  await expect(table.getByRole("cell", { name: "Big" })).toBeVisible();
});

test("Cancel and Escape leave the note's text alone", async ({ page }) => {
  await openNew(page, "Blocks cancel");
  await type(page, "Keep me");
  await main(page).getByRole("button", { name: "Insert block" }).click();
  await page.getByLabel("Filter blocks").fill("table");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Insert table" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(content(page)).toHaveValue("Keep me");
  await expect(content(page)).toBeFocused();

  await main(page).getByRole("button", { name: "Insert block" }).click();
  await page.getByLabel("Filter blocks").fill("table");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(content(page)).toHaveValue("Keep me");
});

test("editing an existing note offers the same menu and keeps a callout through a save", async ({ page }) => {
  await openNew(page, "Blocks existing");
  await type(page, "Body text");
  const id = await create(page);

  await page.goto(`/notes/${id}`);
  const edit = main(page).getByRole("button", { name: "Edit", exact: true });
  await expect(async () => {
    await edit.click();
    await expect(content(page)).toBeVisible({ timeout: 500 });
  }).toPass();
  await content(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/warn");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Mind the edge");
  await main(page).getByRole("button", { name: "Save changes" }).click();
  await expect(main(page).getByText("Saved and re-indexed.")).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await main(page).getByRole("button", { name: "Done" }).click();
  await expect(main(page).locator('[data-callout="warning"]')).toContainText("Mind the edge");
  await expect(main(page).locator('[data-callout="warning"]')).toContainText("Warning");
  await expect(main(page).getByText("Body text")).toBeVisible();
});

test("on a phone the menu and the table editor fit the screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openNew(page, "Blocks phone");
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);

  await main(page).getByRole("button", { name: "Insert block" }).click();
  await expect(menu(page)).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);

  await page.getByLabel("Filter blocks").fill("table");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Insert table" });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 4; i++) await dialog.getByRole("button", { name: "Add column" }).click();
  expect(await overflow()).toBeLessThanOrEqual(0);
  const box = await dialog.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  // A wide table scrolls inside its own box, never the page.
  expect(await dialog.getByRole("group", { name: "Table cells" }).evaluate((el) => el.parentElement!.scrollWidth > el.parentElement!.clientWidth)).toBe(true);
});

test("Insert block before clicking into the text of an existing note adds the block at the end", async ({ page }) => {
  await openNew(page, "Blocks untouched");
  await type(page, "Body text");
  const id = await create(page);

  await page.goto(`/notes/${id}`);
  const edit = main(page).getByRole("button", { name: "Edit", exact: true });
  await expect(async () => {
    await edit.click();
    await expect(content(page)).toBeVisible({ timeout: 500 });
  }).toPass();
  // No click in the text first: the insertion point must still be the end, not the top.
  await main(page).getByRole("button", { name: "Insert block" }).click();
  await page.getByLabel("Filter blocks").fill("divider");
  await page.keyboard.press("Enter");
  await expect(content(page)).toHaveValue("Body text\n\n---\n");
});

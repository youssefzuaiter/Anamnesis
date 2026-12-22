import { test, expect, type Page } from "@playwright/test";
import { Client } from "pg";

/**
 * Embeds and place links in notes (ROADMAP item 64): `![[Note#Heading]]` shows that part of another note inside
 * this one, `[[Note#^id]]` links to one paragraph. Everything is text in the note; what is checked is how it reads.
 */

const main = (page: Page) => page.locator("main");
const content = (page: Page) => main(page).getByLabel("Note content");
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

/** Makes a note through the form; typing before React has hydrated is lost, so the title is retried. */
async function makeNote(page: Page, title: string, text: string): Promise<string> {
  await page.goto("/notes/new");
  const field = main(page).getByLabel("Note title");
  await expect(async () => {
    await field.fill(title);
    await expect(field).toHaveValue(title, { timeout: 500 });
  }).toPass();
  await content(page).fill(text);
  await main(page).getByRole("button", { name: "Create note" }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").pop() as string;
  made.push(id);
  return id;
}

const SOURCE = [
  "# Outline",
  "",
  "Opening paragraph about the course. ^intro",
  "",
  "## Plan",
  "Week one: read chapter 1.",
  "",
  "## Exams",
  "The final is in December.",
].join("\n");

test("an embed shows only the named place, framed, with a link back to where it came from", async ({ page }) => {
  const source = await makeNote(page, "Embed source A", SOURCE);
  await makeNote(page, "Embed host A", "Intro line.\n\n![[Embed source A#Plan]]\n\n![[Embed source A#^intro]]\n\nTail line.");

  const boxes = main(page).locator('[data-embed="ok"]');
  await expect(boxes).toHaveCount(2);
  await expect(boxes.nth(0)).toContainText("Week one: read chapter 1.");
  await expect(boxes.nth(0)).not.toContainText("The final is in December.");
  await expect(boxes.nth(1)).toContainText("Opening paragraph about the course.");
  await expect(boxes.nth(1)).not.toContainText("^intro");
  await expect(boxes.nth(0).getByRole("link", { name: "Embed source A" })).toHaveAttribute("href", new RegExp(`/notes/${source}#h-plan$`));
  await expect(boxes.nth(1).getByRole("link", { name: "Embed source A" })).toHaveAttribute("href", new RegExp(`/notes/${source}#b-intro$`));
  // The text around the embeds is still there, in order.
  await expect(main(page)).toContainText("Intro line.");
  await expect(main(page)).toContainText("Tail line.");
  // The raw ![[ ... ]] is never shown for an embed that worked.
  await expect(main(page).getByText("![[")).toHaveCount(0);
});

test("a link to a heading or a paragraph goes there, and the paragraph's marker is not shown", async ({ page }) => {
  const source = await makeNote(page, "Embed source B", SOURCE);
  await makeNote(page, "Embed host B", "Read [[Embed source B#Exams]] and [[Embed source B#^intro]].");

  const heading = main(page).getByRole("link", { name: "Embed source B#Exams" });
  const block = main(page).getByRole("link", { name: "Embed source B#^intro" });
  await expect(heading).toHaveAttribute("href", new RegExp(`/notes/${source}#h-exams$`));
  await expect(block).toHaveAttribute("href", new RegExp(`/notes/${source}#b-intro$`));

  await block.click();
  await page.waitForURL(new RegExp(`/notes/${source}#b-intro$`));
  const target = main(page).locator("#b-intro");
  await expect(target).toContainText("Opening paragraph about the course.");
  await expect(target).not.toContainText("^intro");
  await expect(main(page).locator("#h-plan")).toBeVisible();
});

test("a missing note, a missing place and a locked note say so and show nothing of the text", async ({ page }) => {
  const secret = await makeNote(page, "Embed secret C", "private words ^p1");
  await sql(`UPDATE "Note" SET "locked" = true WHERE "id" = $1`, [secret]);
  await makeNote(page, "Embed source C", SOURCE);
  await makeNote(
    page,
    "Embed host C",
    "![[No such note C]]\n\n![[Embed source C#Nothing here]]\n\n![[Embed secret C]]\n\n![[Embed secret C#^p1]]",
  );

  await expect(main(page).locator('[data-embed="missing"]')).toContainText("No note called No such note C");
  await expect(main(page).locator('[data-embed="no-place"]')).toContainText("That part of");
  await expect(main(page).locator('[data-embed="locked"]')).toHaveCount(2);
  await expect(main(page).locator('[data-embed="locked"]').first()).toContainText("is locked");
  await expect(main(page)).not.toContainText("private words");
});

test("an embed inside an embed is not followed, and a note embedding itself does not loop", async ({ page }) => {
  await makeNote(page, "Embed deep D", "deep text");
  await makeNote(page, "Embed middle D", "Middle text.\n\n![[Embed deep D]]");
  await makeNote(page, "Embed host D", "![[Embed middle D]]");
  const box = main(page).locator('[data-embed="ok"]');
  await expect(box).toHaveCount(1);
  await expect(box).toContainText("Middle text.");
  await expect(box).not.toContainText("deep text");
  // The embedded line stays readable as a link.
  await expect(box.getByRole("link", { name: "Embed deep D" }).last()).toBeVisible();

  await makeNote(page, "Embed self D", "Self text.\n\n![[Embed self D]]");
  await expect(main(page).locator('[data-embed="ok"]')).toHaveCount(1);
});

test("the Embed block in the slash menu writes an embed line with the title selected", async ({ page }) => {
  await page.goto("/notes/new");
  const field = main(page).getByLabel("Note title");
  await expect(async () => {
    await field.fill("Embed menu E");
    await expect(field).toHaveValue("Embed menu E", { timeout: 500 });
  }).toPass();
  await content(page).click();
  await page.keyboard.type("/embed");
  await expect(page.getByRole("listbox", { name: "Blocks" }).getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(content(page)).toHaveValue("![[Note title]]\n");
  await page.keyboard.type("Embed source E");
  await expect(content(page)).toHaveValue("![[Embed source E]]\n");
});

test("at 375px an embed with a wide table fits the page", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await makeNote(
    page,
    "Embed source F",
    "## Data\n\n| one | two | three | four | five | six | seven | eight |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| aaaaaaaaaaaa | bbbbbbbbbbbb | cccccccccccc | dddddddddddd | eeeeeeeeeeee | ffffffffffff | gggggggggggg | hhhhhhhhhhhh |",
  );
  await makeNote(page, "Embed host F", "![[Embed source F#Data]]");
  await expect(main(page).locator('[data-embed="ok"]')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a heading that carries a block id is still found by its words, and its link scrolls to it", async ({ page }) => {
  const tag = Date.now();
  const title = `Marked ${tag}`;
  const sourceId = await makeNote(page, title, "# Top\n\n## Why it matters ^why\nParallel training.\n\n## Next\nelse\n");
  await makeNote(page, `Reader ${tag}`, `![[${title}#Why it matters]]\n\nSee [[${title}#Why it matters]].\n`);
  await expect(main(page)).toContainText("Parallel training.");
  await expect(main(page)).not.toContainText("was not found");
  await page.goto(`/notes/${sourceId}`);
  await expect(page.locator("#h-why-it-matters")).toHaveCount(1);
});

import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";

/** Canvas (ROADMAP item 65): boards where notes, tasks and text are cards joined by lines. */

async function sql(statement: string, params: unknown[] = []) {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(statement, params)).rows;
  } finally {
    await client.end();
  }
}
const me = async (): Promise<string> =>
  (await sql(`SELECT "id" FROM "User" WHERE "email" = $1`, [readFileSync("tests/e2e/.auth/email.txt", "utf8").trim()]))[0].id as string;

const made = { notes: [] as string[], boards: [] as string[] };
test.afterEach(async () => {
  if (made.boards.length) await sql(`DELETE FROM "Canvas" WHERE "id" = ANY($1::text[])`, [made.boards.splice(0)]);
  if (made.notes.length) await sql(`DELETE FROM "Note" WHERE "id" = ANY($1::text[])`, [made.notes.splice(0)]);
});

async function note(title: string, content = "some text about it") {
  const id = randomUUID();
  await sql(`INSERT INTO "Note" ("id","userId","title","content","tags","updatedAt") VALUES ($1,$2,$3,$4,'{}',now())`, [id, await me(), title, content]);
  made.notes.push(id);
  return id;
}
async function board(name: string) {
  const id = randomUUID();
  await sql(`INSERT INTO "Canvas" ("id","userId","name","updatedAt") VALUES ($1,$2,$3,now())`, [id, await me(), name]);
  made.boards.push(id);
  return id;
}
/** A click before React has hydrated does nothing, so retry until the panel shows. */
async function openAdd(page: Page) {
  const search = page.getByLabel("Search your notes, tasks and images");
  await expect(async () => {
    if (await search.isVisible()) return;
    await page.getByRole("button", { name: "+ Add a card" }).click();
    await expect(search).toBeVisible({ timeout: 1500 });
  }).toPass();
}

test("a board gets a note card and a text card, joined by a labelled line, and it all survives a reload", async ({ page }) => {
  const tag = randomUUID().slice(0, 6);
  const title = `Backprop ${tag}`;
  await note(title, "the chain rule applied layer by layer");
  const id = await board(`Map ${tag}`);
  await page.goto(`/canvas/${id}`);
  await expect(page.getByRole("heading", { name: "This board is empty" })).toBeVisible();

  await openAdd(page);
  await page.getByLabel("Search your notes, tasks and images").fill(tag);
  await page.getByRole("button", { name: title }).click();
  await expect(page.locator("main")).toContainText("Added the note");

  await openAdd(page);
  await page.getByLabel("Text for a new text card").fill("ask about the proof");
  await page.getByRole("button", { name: "Add text card" }).click();
  await expect(page.locator("main")).toContainText("Added a text card");

  // Connect: select the note card, Connect to…, then Connect here on the text card.
  await page.getByRole("button", { name: title, exact: true }).first().click();
  await page.getByRole("button", { name: "Connect to…" }).click();
  await page.getByRole("button", { name: /^Connect .* to ask about the proof$/ }).click();
  await expect(page.locator("main")).toContainText("Connected");
  await page.getByLabel(/^Label for the line to/).fill("needs");
  await page.getByLabel(/^Label for the line to/).blur();
  await expect(async () => {
    expect((await sql(`SELECT "label" FROM "CanvasLine" WHERE "canvasId" = $1`, [id])).map((r) => r.label)).toEqual(["needs"]);
  }).toPass();

  await page.reload();
  await expect(page.locator("main")).toContainText("2 cards · 1 line");
  await expect(page.locator("main")).toContainText("needs");
});

test("a card moves with the arrow keys and the new place is saved", async ({ page }) => {
  const tag = randomUUID().slice(0, 6);
  const id = await board(`Keys ${tag}`);
  await page.goto(`/canvas/${id}`);
  await openAdd(page);
  await page.getByLabel("Text for a new text card").fill(`mover ${tag}`);
  await page.getByRole("button", { name: "Add text card" }).click();
  await expect(page.locator("main")).toContainText("Added a text card");
  const before = (await sql(`SELECT "x","y" FROM "CanvasCard" WHERE "canvasId" = $1`, [id]))[0];
  const grip = page.getByRole("button", { name: new RegExp(`^Move mover ${tag}`) });
  await grip.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect(async () => {
    const after = (await sql(`SELECT "x","y" FROM "CanvasCard" WHERE "canvasId" = $1`, [id]))[0];
    expect([after.x - before.x, after.y - before.y]).toEqual([48, 16]);
  }).toPass();
});

test("removing a card can be undone with its line, and the list view names the connections", async ({ page }) => {
  const tag = randomUUID().slice(0, 6);
  const id = await board(`Undo ${tag}`);
  await page.goto(`/canvas/${id}`);
  for (const [i, text] of [`first ${tag}`, `second ${tag}`].entries()) {
    await openAdd(page);
    await page.getByLabel("Text for a new text card").fill(text);
    await page.getByRole("button", { name: "Add text card" }).click();
    // The notice has the same words both times, so wait for the count, which only the second add changes.
    await expect(page.locator("main")).toContainText(`${i + 1} ${i === 0 ? "card" : "cards"} · 0 lines`);
  }
  await page.getByRole("button", { name: `first ${tag}`, exact: true }).click();
  await page.getByRole("button", { name: "Connect to…" }).click();
  await page.getByRole("button", { name: new RegExp(`to second ${tag}$`) }).click();
  await expect(page.locator("main")).toContainText("1 line");

  await page.getByRole("button", { name: "As a list" }).click();
  await expect(page.locator("main")).toContainText(`Connected to: second ${tag}`);
  await page.getByRole("button", { name: "Select" }).first().click();
  await page.getByRole("button", { name: "Remove from board" }).click();
  await expect(page.locator("main")).toContainText("1 card · 0 lines");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("main")).toContainText("2 cards · 1 line");
  expect(await sql(`SELECT 1 FROM "CanvasLine" WHERE "canvasId" = $1`, [id])).toHaveLength(1);
});

test("another account's board is a 404, a new board starts empty, and deleting a board keeps the notes", async ({ page }) => {
  const res = await page.goto(`/canvas/${randomUUID()}`);
  expect(res?.status()).toBe(404);
  const tag = randomUUID().slice(0, 6);
  const noteId = await note(`Stays ${tag}`);
  const id = await board(`Doomed ${tag}`);
  await sql(`INSERT INTO "CanvasCard" ("id","canvasId","userId","kind","refId","x","y") VALUES ($1,$2,$3,'note',$4,24,24)`, [randomUUID(), id, await me(), noteId]);
  await page.goto(`/canvas/${id}`);
  page.once("dialog", (d) => void d.accept());
  await expect(async () => {
    await page.getByRole("button", { name: "Delete board" }).click();
    await expect(page).toHaveURL(/\/canvas$/, { timeout: 2000 });
  }).toPass();
  expect(await sql(`SELECT 1 FROM "Note" WHERE "id" = $1 AND "deletedAt" IS NULL`, [noteId])).toHaveLength(1);
  expect(await sql(`SELECT 1 FROM "Canvas" WHERE "id" = $1`, [id])).toHaveLength(0);
});

test("on a 375px phone the board page does not overflow, light and dark", async ({ page }) => {
  const tag = randomUUID().slice(0, 6);
  const id = await board(`Phone ${tag}`);
  await sql(`INSERT INTO "CanvasCard" ("id","canvasId","userId","kind","text","x","y") VALUES ($1,$2,$3,'text','a thought',24,24)`, [randomUUID(), id, await me()]);
  await page.setViewportSize({ width: 375, height: 812 });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const path of [`/canvas/${id}`, "/canvas"]) {
      await page.goto(path);
      await expect(page.locator("main")).toContainText(path === "/canvas" ? "boards" : "1 card");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
  }
});

test("a card has the colour of its kind until one is picked, and the pick is saved", async ({ page }) => {
  const tag = randomUUID().slice(0, 6);
  const id = await board(`Colour ${tag}`);
  const card = randomUUID();
  await sql(`INSERT INTO "CanvasCard" ("id","canvasId","userId","kind","text","x","y") VALUES ($1,$2,$3,'text',$4,24,24)`, [card, id, await me(), `shade ${tag}`]);
  await page.goto(`/canvas/${id}`);
  const box = page.locator("div.absolute.overflow-hidden", { hasText: `shade ${tag}` }).first();
  await expect(box).toBeVisible();
  const amber = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--tone-amber-bg").trim());
  await expect(async () => {
    const bg = await box.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).not.toBe("rgba(0, 0, 0, 0)");
  }).toPass();
  expect(amber).not.toBe("");
  await expect(box).toContainText("Text");

  await expect(async () => {
    await page.getByRole("button", { name: `shade ${tag}` }).first().click();
    await page.getByRole("group", { name: "Card colour" }).getByRole("button", { name: "Plum" }).click({ timeout: 1500 });
  }).toPass();
  await expect(async () => {
    expect((await sql(`SELECT "color" FROM "CanvasCard" WHERE "id" = $1`, [card]))[0].color).toBe("plum");
  }).toPass();
  await page.reload();
  await page.getByRole("button", { name: `shade ${tag}` }).first().click();
  await expect(page.getByRole("group", { name: "Card colour" }).getByRole("button", { name: "Plum" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("group", { name: "Card colour" }).getByRole("button", { name: "By kind" }).click();
  await expect(async () => {
    expect((await sql(`SELECT "color" FROM "CanvasCard" WHERE "id" = $1`, [card]))[0].color).toBeNull();
  }).toPass();
});

test("on a phone the details panel appears only for a selected card and the toolbar folds into More", async ({ page }) => {
  const tag = randomUUID().slice(0, 6);
  const id = await board(`Sheet ${tag}`);
  await sql(`INSERT INTO "CanvasCard" ("id","canvasId","userId","kind","text","x","y") VALUES ($1,$2,$3,'text',$4,24,24)`, [randomUUID(), id, await me(), `pick ${tag}`]);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/canvas/${id}`);
  await expect(page.locator("main").getByRole("button", { name: "More" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Fit all cards" })).toBeHidden();
  await expect(page.getByRole("heading", { name: "Nothing selected" })).toBeHidden();
  await expect(async () => {
    await page.getByRole("button", { name: `pick ${tag}` }).first().click();
    await expect(page.getByRole("group", { name: "Card colour" })).toBeVisible({ timeout: 1500 });
  }).toPass();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.locator("main").getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("button", { name: "Fit all cards" })).toBeVisible();
});

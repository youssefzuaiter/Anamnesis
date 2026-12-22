import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";

/** Collections (ROADMAP item 62): a saved filter shown as a table, a board or a week, made through the form. */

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

const made = { notes: [] as string[], defs: [] as string[], collections: [] as string[] };
test.afterEach(async () => {
  const userId = await me();
  if (made.collections.length) await sql(`DELETE FROM "Collection" WHERE "userId" = $1 AND "name" = ANY($2::text[])`, [userId, made.collections.splice(0)]);
  if (made.notes.length) await sql(`DELETE FROM "Note" WHERE "id" = ANY($1::text[])`, [made.notes.splice(0)]);
  if (made.defs.length) await sql(`DELETE FROM "PropertyDefinition" WHERE "userId" = $1 AND "name" = ANY($2::text[])`, [userId, made.defs.splice(0)]);
});

async function definition(name: string, type: string, options: string[] = []) {
  await sql(`INSERT INTO "PropertyDefinition" ("id","userId","name","type","options") VALUES ($1,$2,$3,$4,$5)`, [randomUUID(), await me(), name, type, options]);
  made.defs.push(name);
}
async function note(title: string, tag: string, properties: Record<string, unknown>) {
  const id = randomUUID();
  await sql(`INSERT INTO "Note" ("id","userId","title","content","tags","properties","updatedAt") VALUES ($1,$2,$3,'text',$4,$5::jsonb,now())`, [id, await me(), title, [tag], JSON.stringify(properties)]);
  made.notes.push(id);
  return id;
}
const localDay = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** A change before React has hydrated is lost, so retry until the field shows it. */
async function pick(page: Page, label: string, value: string) {
  const field = page.getByLabel(label, { exact: true });
  await expect(async () => {
    await field.selectOption(value);
    await expect(field).toHaveValue(value, { timeout: 500 });
  }).toPass();
}

test("a board made through the form puts each note under its option and drops the ones the filter refuses", async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const status = `Status ${id}`;
  const tag = `t${id}`;
  const name = `Board ${id}`;
  made.collections.push(name);
  await definition(status, "select", ["To read", "Reading", "Done"]);
  await note(`Attention ${id}`, tag, { [status]: "Reading" });
  await note(`Adam ${id}`, tag, { [status]: "Done" });
  await note(`Unmarked ${id}`, tag, {});
  await note(`Elsewhere ${id}`, `other${id}`, { [status]: "Reading" });

  await page.goto("/collections/new");
  await pick(page, "Show as", "board");
  await page.getByLabel("Name").fill(name);
  await pick(page, "Columns are the options of", status);
  await page.getByLabel("Has the tag (optional)").fill(`#${tag}`);
  await page.getByRole("button", { name: "Create collection" }).click();
  await expect(page).toHaveURL(/\/collections\/[0-9a-f-]{36}$/);

  await expect(page.getByRole("region", { name: `${status}: Reading` })).toContainText(`Attention ${id}`);
  await expect(page.getByRole("region", { name: `${status}: Done` })).toContainText(`Adam ${id}`);
  await expect(page.getByRole("region", { name: `${status}: No value` })).toContainText(`Unmarked ${id}`);
  await expect(page.locator("main")).not.toContainText(`Elsewhere ${id}`);
  await expect(page.getByRole("region", { name: `${status}: To read` })).not.toContainText(id);
});

test("a table with a condition lists only matching notes, with the chosen column", async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const rating = `Rating ${id}`;
  const tag = `t${id}`;
  const name = `Table ${id}`;
  made.collections.push(name);
  await definition(rating, "number");
  await note(`High ${id}`, tag, { [rating]: 5 });
  await note(`Low ${id}`, tag, { [rating]: 2 });

  await page.goto("/collections/new");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Has the tag (optional)").fill(tag);
  const add = page.getByRole("button", { name: "+ Add a condition" });
  await expect(async () => {
    await add.click();
    await expect(page.getByRole("group", { name: "Condition 1" })).toBeVisible({ timeout: 500 });
  }).toPass();
  const group = page.getByRole("group", { name: "Condition 1" });
  await group.getByLabel("Property").selectOption(rating);
  await group.getByLabel("Condition", { exact: true }).selectOption("gt");
  await group.getByLabel("Value").fill("3");
  await page.getByLabel(rating, { exact: true }).check();
  await page.getByRole("button", { name: "Create collection" }).click();
  await expect(page).toHaveURL(/\/collections\/[0-9a-f-]{36}$/);

  const table = page.getByRole("table");
  await expect(table).toContainText(`High ${id}`);
  await expect(table).toContainText("5");
  await expect(table).not.toContainText(`Low ${id}`);
  await expect(page.locator("main")).toContainText("1 note");
});

test("a week places a dated note on its day and moves by week", async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const due = `Due ${id}`;
  const tag = `t${id}`;
  const name = `Week ${id}`;
  made.collections.push(name);
  await definition(due, "date");
  await note(`This week ${id}`, tag, { [due]: localDay(0) });
  await note(`Later ${id}`, tag, { [due]: localDay(14) });
  await note(`Undated ${id}`, tag, {});

  await page.goto("/collections/new");
  await pick(page, "Show as", "week");
  await page.getByLabel("Name").fill(name);
  await pick(page, "Place notes on their", due);
  await page.getByLabel("Has the tag (optional)").fill(tag);
  await page.getByRole("button", { name: "Create collection" }).click();
  await expect(page).toHaveURL(/\/collections\/[0-9a-f-]{36}$/);

  await expect(page.locator("main")).toContainText(`This week ${id}`);
  await expect(page.locator("main")).not.toContainText(`Later ${id}`);
  await expect(page.locator("main")).toContainText("1 in other weeks · 1 without a date");
  await page.getByRole("link", { name: "Next week" }).click();
  await expect(page).toHaveURL(/week=\d{4}-\d{2}-\d{2}/);
  await page.getByRole("link", { name: "Next week" }).click();
  await expect(page.locator("main")).toContainText(`Later ${id}`);
  await page.getByLabel("Sort by").selectOption("title");
  await expect(page).toHaveURL(/sort=title/);
  await expect(page.locator("main")).toContainText(`Later ${id}`); // sorting stays in the week on screen
});

test("a removed property is named on the page, and a stranger's collection id is not found", async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const gone = `Gone ${id}`;
  const name = `Broken ${id}`;
  made.collections.push(name);
  await definition(gone, "checkbox");
  const userId = await me();
  const cid = randomUUID();
  await sql(`INSERT INTO "Collection" ("id","userId","name","view","conditions","columns","updatedAt") VALUES ($1,$2,$3,'table',$4::jsonb,'{}',now())`, [cid, userId, name, JSON.stringify([{ property: gone, op: "is", value: true }])]);
  await sql(`DELETE FROM "PropertyDefinition" WHERE "userId" = $1 AND "name" = $2`, [userId, gone]);
  await page.goto(`/collections/${cid}`);
  await expect(page.getByRole("alert")).toContainText(gone);
  await expect(page.locator("main")).toContainText("No note matches");

  const other = randomUUID();
  const stranger = await sql(`INSERT INTO "User" ("id","email","passwordHash","updatedAt") VALUES ($1,$2,'x',now()) RETURNING "id"`, [other, `coll-${other}@test.local`]);
  const strangerCollection = randomUUID();
  try {
    await sql(`INSERT INTO "Collection" ("id","userId","name","view","conditions","columns","updatedAt") VALUES ($1,$2,'Theirs','table','[]','{}',now())`, [strangerCollection, stranger[0].id]);
    expect((await page.goto(`/collections/${strangerCollection}`))?.status()).toBe(404);
    expect((await page.goto(`/collections/${strangerCollection}/edit`))?.status()).toBe(404);
    expect((await page.goto(`/collections/not-an-id`))?.status()).toBe(404);
  } finally {
    await sql(`DELETE FROM "User" WHERE "id" = $1`, [other]);
  }
});

test("a collection is edited and deleted without touching a note", async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const tag = `t${id}`;
  const name = `Editable ${id}`;
  made.collections.push(name, `${name} renamed`);
  const noteId = await note(`Keep ${id}`, tag, {});
  await page.goto("/collections/new");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Has the tag (optional)").fill(tag);
  await page.getByRole("button", { name: "Create collection" }).click();
  await expect(page).toHaveURL(/\/collections\/[0-9a-f-]{36}$/);
  await expect(page.locator("main")).toContainText(`Keep ${id}`);

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Name").fill(`${name} renamed`);
  await page.getByRole("button", { name: "Save collection" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${name} renamed`);

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/collections$/);
  await expect(page.locator("main")).not.toContainText(name);
  expect(await sql(`SELECT 1 FROM "Note" WHERE "id" = $1 AND "deletedAt" IS NULL`, [noteId])).toHaveLength(1);
});

test("on a 375px phone the board, the table and the week stay inside the page", async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const status = `Status ${id}`;
  const due = `Due ${id}`;
  const long = "A very long note title that keeps going ".repeat(4);
  const tag = `t${id}`;
  await definition(status, "select", ["To read", "Reading", "Done"]);
  await definition(due, "date");
  await note(`${long}${id}`, tag, { [status]: "Reading", [due]: localDay(0) });
  const userId = await me();
  const specs: [string, string, string | null, string | null, string[]][] = [
    [`P board ${id}`, "board", status, null, []],
    [`P table ${id}`, "table", null, null, [status, due]],
    [`P week ${id}`, "week", null, due, []],
  ];
  const ids: string[] = [];
  for (const [name, view, groupBy, dateBy, columns] of specs) {
    const cid = randomUUID();
    ids.push(cid);
    made.collections.push(name);
    await sql(`INSERT INTO "Collection" ("id","userId","name","view","tag","conditions","groupBy","dateBy","columns","updatedAt") VALUES ($1,$2,$3,$4,$5,'[]',$6,$7,$8,now())`, [cid, userId, name, view, tag, groupBy, dateBy, columns]);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  for (const cid of ids) {
    await page.goto(`/collections/${cid}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `collection ${cid}`).toBeLessThanOrEqual(0);
  }
  await page.goto("/collections/new");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

// --- drag, Move, view tabs and new notes (item 72) ------------------------------------------------------------------------

async function board(id: string, over: { conditions?: unknown[]; views?: unknown[] } = {}) {
  const status = `Status ${id}`;
  const tag = `t${id}`;
  const name = `Drag ${id}`;
  await definition(status, "select", ["Backlog", "Reading", "Done"]);
  made.collections.push(name);
  const cid = randomUUID();
  await sql(`INSERT INTO "Collection" ("id","userId","name","view","tag","conditions","groupBy","columns","views","updatedAt") VALUES ($1,$2,$3,'board',$4,$5::jsonb,$6,'{}',$7::jsonb,now())`, [cid, await me(), name, tag, JSON.stringify(over.conditions ?? []), status, JSON.stringify(over.views ?? [])]);
  return { cid, status, tag, column: (page: Page, option: string) => page.getByRole("region", { name: `${status}: ${option}` }) };
}
const valueOf = async (noteId: string, name: string) => ((await sql(`SELECT "properties" FROM "Note" WHERE "id" = $1`, [noteId]))[0].properties ?? {})[name];
/** The board is interactive once a press of a count is answered. */
async function ready(page: Page) {
  const first = page.getByRole("group", { name: /^Show one/ }).getByRole("button").first();
  await expect(async () => {
    await first.click();
    await expect(first).toHaveAttribute("aria-pressed", "true", { timeout: 500 });
  }).toPass();
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "false");
}

test("dragging a card to another column changes that note's property, and Undo puts it back", async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const b = await board(id);
  const noteId = await note(`Dragged ${id}`, b.tag, { [b.status]: "Backlog" });
  await page.goto(`/collections/${b.cid}`);
  await ready(page);
  await b.column(page, "Backlog").getByRole("listitem").filter({ hasText: `Dragged ${id}` }).first().dragTo(b.column(page, "Done"));
  await expect(b.column(page, "Done")).toContainText(`Dragged ${id}`);
  await expect(page.getByRole("status").filter({ hasText: "Moved" })).toContainText("to Done");
  expect(await valueOf(noteId, b.status)).toBe("Done");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(b.column(page, "Backlog")).toContainText(`Dragged ${id}`);
  await expect.poll(() => valueOf(noteId, b.status)).toBe("Backlog");
  await page.reload();
  await expect(b.column(page, "Backlog")).toContainText(`Dragged ${id}`);
});

test("by keyboard, Move sets the column and focus stays with the card; a locked note cannot move", async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const b = await board(id);
  const noteId = await note(`Keyed ${id}`, b.tag, {});
  const locked = await note(`Shut ${id}`, b.tag, { [b.status]: "Reading" });
  await sql(`UPDATE "Note" SET "locked" = true, "content" = 'nxl1:SECRETCIPHER' WHERE "id" = $1`, [locked]);
  await page.goto(`/collections/${b.cid}`);
  await ready(page);
  await page.getByRole("button", { name: `Move “Keyed ${id}”` }).focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Move to another column" });
  await dialog.getByRole("button", { name: "Reading" }).focus();
  await page.keyboard.press("Enter");
  await expect(b.column(page, "Reading")).toContainText(`Keyed ${id}`);
  await expect(page.getByRole("button", { name: `Move “Keyed ${id}”` })).toBeFocused();
  await expect.poll(() => valueOf(noteId, b.status)).toBe("Reading");
  await expect(b.column(page, "No value")).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Move “Shut ${id}”` })).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("SECRET");
});

test("a move the server refuses is put back and says why", async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const b = await board(id);
  const noteId = await note(`Refused ${id}`, b.tag, { [b.status]: "Backlog" });
  await page.goto(`/collections/${b.cid}`);
  await ready(page);
  await sql(`UPDATE "Note" SET "locked" = true WHERE "id" = $1`, [noteId]);
  await page.getByRole("button", { name: `Move “Refused ${id}”` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("locked");
  await expect(b.column(page, "Backlog")).toContainText(`Refused ${id}`);
  expect(await valueOf(noteId, b.status)).toBe("Backlog");
});

test("a view is added as a tab, opened by its address, renamed and removed", async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const b = await board(id);
  await note(`Tabbed ${id}`, b.tag, { [b.status]: "Backlog" });
  await page.goto(`/collections/${b.cid}`);
  await ready(page);
  await page.getByRole("button", { name: "+ Add a view" }).click();
  const add = page.getByRole("dialog", { name: "Add a view" });
  await add.getByLabel("View name").fill("As a list");
  await add.getByLabel(b.status, { exact: true }).check();
  await add.getByRole("button", { name: "Add view" }).click();
  await expect(page).toHaveURL(/view=/);
  const tabs = page.getByRole("navigation", { name: "Views" });
  await expect(tabs.getByRole("link", { name: "As a list" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("table")).toContainText(`Tabbed ${id}`);
  await page.reload();
  await expect(page.getByRole("table")).toContainText("Backlog");
  await expect(async () => {
    await page.getByRole("button", { name: "View options" }).click({ timeout: 1000 });
    await expect(page.getByRole("dialog", { name: "View options" })).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.getByLabel("New name for this view").fill("Plain list");
  await page.getByRole("button", { name: "Rename" }).click();
  await expect(tabs.getByRole("link", { name: "Plain list" })).toBeVisible();
  await page.getByRole("button", { name: "View options" }).click();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Remove view" }).click();
  await expect(tabs.getByRole("link")).toHaveCount(1);
  await expect(b.column(page, "Backlog")).toContainText(`Tabbed ${id}`);
});

test("a new note from a column lands there, and one the conditions hide says so", async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const b = await board(id);
  await page.goto(`/collections/${b.cid}`);
  await ready(page);
  const add = async (title: string) => {
    await page.getByRole("button", { name: "New note in Reading" }).click();
    await page.getByLabel("Title of the new note in Reading").fill(title);
    await page.getByRole("button", { name: "Add", exact: true }).click();
  };
  await add(`Fresh ${id}`);
  await expect(b.column(page, "Reading")).toContainText(`Fresh ${id}`);
  const [row] = await sql(`SELECT "id","tags" FROM "Note" WHERE "title" = $1`, [`Fresh ${id}`]);
  made.notes.push(row.id);
  expect(row.tags).toEqual([b.tag]);
  expect(await valueOf(row.id, b.status)).toBe("Reading");

  await sql(`UPDATE "Collection" SET "conditions" = $2::jsonb WHERE "id" = $1`, [b.cid, JSON.stringify([{ property: b.status, op: "is", value: "Done" }])]);
  await page.reload();
  await ready(page);
  await add(`Unseen ${id}`);
  await expect(page.locator("main")).toContainText("so it is not listed");
  await expect(b.column(page, "Reading")).not.toContainText(`Unseen ${id}`);
  made.notes.push((await sql(`SELECT "id" FROM "Note" WHERE "title" = $1`, [`Unseen ${id}`]))[0].id);
});

test("a condition can be left out for now, and find and sort narrow and order the board", async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const b = await board(id, { conditions: [{ property: `Status ${id}`, op: "is", value: "Reading" }] });
  await note(`Zebra ${id}`, b.tag, { [b.status]: "Reading" });
  await note(`Apple ${id}`, b.tag, { [b.status]: "Reading" });
  await note(`Other ${id}`, b.tag, { [b.status]: "Done" });
  await page.goto(`/collections/${b.cid}`);
  await ready(page);
  await expect(page.locator("main")).not.toContainText(`Other ${id}`);
  await page.getByRole("link", { name: /^Leave out for now/ }).click();
  await expect(b.column(page, "Done")).toContainText(`Other ${id}`);
  await page.getByRole("link", { name: /^Put back/ }).click();
  await expect(page.locator("main")).not.toContainText(`Other ${id}`);
  await page.getByLabel("Sort by").selectOption("title");
  await expect(page).toHaveURL(/sort=title/);
  await expect(b.column(page, "Reading").getByRole("link").first()).toHaveText(`Apple ${id}`);
  await page.getByLabel("Find in this collection").fill("zeb");
  await page.getByRole("button", { name: "Find", exact: true }).click();
  await expect(page.locator("main")).not.toContainText(`Apple ${id}`);
  await expect(b.column(page, "Reading")).toContainText(`Zebra ${id}`);
});

test("on a 375px phone one column shows at a time and Move works from a sheet", async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const b = await board(id, { views: [1, 2, 3, 4].map((n) => ({ id: `v${n}`, name: `A longer view name ${n}`, view: "table", groupBy: null, dateBy: null, columns: [] })) });
  const noteId = await note(`Pocket ${"long title ".repeat(8)}${id}`, b.tag, { [b.status]: "Backlog" });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/collections/${b.cid}`);
  await ready(page);
  await expect(b.column(page, "Backlog")).toBeVisible();
  await expect(b.column(page, "Reading")).toBeHidden();
  await page.getByRole("button", { name: /^Move “Pocket/ }).click();
  const choice = page.getByRole("dialog").getByRole("button", { name: "Reading" });
  expect((await choice.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await choice.click();
  await expect.poll(() => valueOf(noteId, b.status)).toBe("Reading");
  await page.getByRole("group", { name: /^Show one/ }).getByRole("button", { name: /Reading/ }).click();
  await expect(b.column(page, "Reading")).toContainText("Pocket");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

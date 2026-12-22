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

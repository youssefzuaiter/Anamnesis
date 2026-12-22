import { test, expect, type Page } from "@playwright/test";
import { Client } from "pg";

/** Notes that come back on a schedule, and asking about one collection (ROADMAP item 67), through the browser. Rows are made by SQL for the run's account and removed after. */
const main = (page: Page) => page.locator("main");
const stamp = `${Date.now()}`;
const title = `Resurface ${stamp}`;
const collName = `Coll ${stamp}`;
let userId = "";
let noteId = "";

async function sql(statement: string, params: unknown[] = []) {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(statement, params)).rows as Record<string, string>[];
  } finally {
    await client.end();
  }
}

test.beforeEach(async () => {
  userId = (await sql(`SELECT "id" FROM "User" WHERE "email" LIKE 'e2e-%' ORDER BY "createdAt" DESC LIMIT 1`))[0].id;
  noteId = (await sql(`INSERT INTO "Note" ("id","userId","title","content","tags","updatedAt") VALUES (gen_random_uuid(), $1, $2, 'an idea', '{resurf}', now()) RETURNING "id"`, [userId, title]))[0].id;
});
test.afterEach(async () => {
  await sql(`DELETE FROM "Note" WHERE "userId" = $1 AND "title" = $2`, [userId, title]);
  await sql(`DELETE FROM "Collection" WHERE "userId" = $1 AND "name" = $2`, [userId, collName]);
});

test("a note can be asked to come back, and stopped", async ({ page }) => {
  await page.goto(`/notes/${noteId}`);
  const start = page.getByRole("button", { name: "Bring this back later" });
  await expect(async () => {
    await start.click();
    await expect(page.getByRole("button", { name: "Stop bringing this back" })).toBeVisible({ timeout: 4000 });
  }).toPass({ timeout: 30_000 });
  await expect(main(page)).toContainText("Next:");
  expect(await sql(`SELECT 1 FROM "NoteResurface" WHERE "noteId" = $1`, [noteId])).toHaveLength(1);
  await page.getByRole("button", { name: "Stop bringing this back" }).click();
  await expect(page.getByRole("button", { name: "Bring this back later" })).toBeVisible();
  expect(await sql(`SELECT 1 FROM "NoteResurface" WHERE "noteId" = $1`, [noteId])).toHaveLength(0);
});

test("a due note shows on Today; Got it moves it three days out and it leaves the card", async ({ page }) => {
  await sql(`INSERT INTO "NoteResurface" ("id","userId","noteId","step","nextAt") VALUES (gen_random_uuid(), $1, $2, 0, now() - interval '1 hour')`, [userId, noteId]);
  await page.goto("/");
  const region = page.getByRole("region", { name: "Coming back today" });
  await expect(region.getByText(title)).toBeVisible();
  const got = region.getByRole("button", { name: "Got it" }).first();
  await expect(async () => {
    await got.click();
    await expect(region).toContainText("Got it. Back in 3 days.", { timeout: 4000 });
  }).toPass({ timeout: 30_000 });
  const row = (await sql(`SELECT "step" FROM "NoteResurface" WHERE "noteId" = $1`, [noteId]))[0];
  expect(row.step).toBe(1);
  await page.reload();
  await expect(page.getByRole("region", { name: "Coming back today" }).getByText(title)).toHaveCount(0);
});

test("Ask about this collection opens the assistant limited to it", async ({ page }) => {
  const id = (await sql(`INSERT INTO "Collection" ("id","userId","name","view","tag","conditions","columns","updatedAt") VALUES (gen_random_uuid(), $1, $2, 'table', 'resurf', '[]', '{}', now()) RETURNING "id"`, [userId, collName]))[0].id;
  await page.goto(`/collections/${id}`);
  await page.getByRole("link", { name: "Ask about this collection" }).click();
  await expect(page).toHaveURL(new RegExp(`/ai\\?scope=collection:${id}`));
  await expect(main(page)).toContainText("Searching only the notes in this collection");
  await expect(page.getByLabel("Ask about")).toHaveValue(`collection:${id}`);
});

test("a phone shows the Today card without overflow, light and dark", async ({ page }) => {
  await sql(`INSERT INTO "NoteResurface" ("id","userId","noteId","step","nextAt") VALUES (gen_random_uuid(), $1, $2, 0, now() - interval '1 hour')`, [userId, noteId]);
  await page.setViewportSize({ width: 375, height: 800 });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Coming back today" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
});

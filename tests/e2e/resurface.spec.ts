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

test("the command palette brings the open note back later, and stops it", async ({ page }) => {
  await page.goto(`/notes/${noteId}`);
  await page.waitForLoadState("networkidle");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await page.keyboard.press("ControlOrMeta+k");
  await palette.getByLabel("Search or jump to").fill("bring");
  await palette.getByRole("button", { name: "Bring this back later" }).click();
  await expect(palette.getByRole("status")).toHaveText("This note comes back tomorrow.");
  expect(await sql(`SELECT 1 FROM "NoteResurface" WHERE "noteId" = $1`, [noteId])).toHaveLength(1);
  await expect(main(page).getByRole("button", { name: "Stop bringing this back" })).toBeVisible();
  // By keyboard this time: the typed words still match the command, which now says the opposite.
  await palette.getByLabel("Search or jump to").press("Enter");
  await expect(palette.getByRole("status")).toHaveText("This note will not come back.");
  // Closed and opened with the shortcut, the last message is gone.
  await page.keyboard.press("ControlOrMeta+k");
  await expect(palette).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(palette).toBeVisible();
  await expect(palette.getByRole("status")).toHaveText("");
  expect(await sql(`SELECT 1 FROM "NoteResurface" WHERE "noteId" = $1`, [noteId])).toHaveLength(0);
});

test("the palette offers it only on a note", async ({ page }) => {
  await page.goto("/notes");
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByLabel("Search or jump to").fill("bring this back");
  await expect(palette).toContainText("Nothing matched");
});

test("a collection's table shows when its notes come back, only if one does", async ({ page }) => {
  const id = (await sql(`INSERT INTO "Collection" ("id","userId","name","view","tag","conditions","columns","updatedAt") VALUES (gen_random_uuid(), $1, $2, 'table', 'resurf', '[]', '{}', now()) RETURNING "id"`, [userId, collName]))[0].id;
  await page.goto(`/collections/${id}`);
  const table = main(page).getByRole("table");
  await expect(table.getByText(title)).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "Due to revisit" })).toHaveCount(0);
  await sql(`INSERT INTO "NoteResurface" ("id","userId","noteId","step","nextAt") VALUES (gen_random_uuid(), $1, $2, 1, '2032-03-10T12:00:00Z')`, [userId, noteId]);
  await page.reload();
  await expect(table.getByRole("columnheader", { name: "Due to revisit" })).toBeVisible();
  await expect(table.getByRole("row", { name: title })).toContainText("10 Mar 2032");
  await sql(`UPDATE "NoteResurface" SET "nextAt" = now() - interval '1 hour' WHERE "noteId" = $1`, [noteId]);
  await page.reload();
  await expect(table.getByRole("row", { name: title })).toContainText("Now");
});

test("the buttons in a note's toolbar are evenly spaced", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/notes/${noteId}`);
  const bar = page.getByRole("group", { name: "Note actions" });
  const box = async (name: RegExp) => (await bar.getByRole("button", { name }).boundingBox())!;
  const [lock, card, later] = [await box(/^Lock/), await box(/^New card$/), await box(/^Bring this back later$/)];
  const first = card.x - (lock.x + lock.width);
  const second = later.x - (card.x + card.width);
  expect(Math.abs(first - second), `gaps of ${first}px and ${second}px`).toBeLessThan(1);
});

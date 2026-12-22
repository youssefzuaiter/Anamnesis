import { test, expect, type Page } from "@playwright/test";
import { Client } from "pg";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/** Folder sync, driven through the browser: a preview writes nothing, Sync now does what the preview said, Stop leaves both sides alone. */
const folder = path.join(process.cwd(), "tests", "e2e", ".auth", "vault");
const main = (page: Page) => page.locator("main");
const stamp = `${Date.now()}`;
const mine = `Sync mine ${stamp}`;
const theirs = `Sync file ${stamp}`;

async function sql(statement: string, params: unknown[] = []) {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(statement, params)).rows as Record<string, string>[];
  } finally {
    await client.end();
  }
}
let userId = "";

test.beforeEach(async () => {
  userId = (await sql(`SELECT "id" FROM "User" WHERE "email" LIKE 'e2e-%' ORDER BY "createdAt" DESC LIMIT 1`))[0].id;
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  await sql(`DELETE FROM "NoteSync" WHERE "userId" = $1`, [userId]);
  await sql(`INSERT INTO "Note" ("id","userId","title","content","tags","updatedAt") VALUES (gen_random_uuid(), $1, $2, 'written in the app', '{}', now())`, [userId, mine]);
  await writeFile(path.join(folder, `${theirs}.md`), "# Written in Obsidian\n\nbody\n");
});
test.afterEach(async () => {
  await sql(`DELETE FROM "NoteSync" WHERE "userId" = $1`, [userId]);
  await sql(`DELETE FROM "Note" WHERE "userId" = $1 AND ("title" = $2 OR "title" = $3)`, [userId, mine, theirs]);
  await rm(folder, { recursive: true, force: true });
});

async function open(page: Page) {
  await page.goto("/settings");
  const preview = page.getByRole("button", { name: "Preview" });
  await expect(async () => {
    await preview.click();
    await expect(main(page)).toContainText("Preview: nothing has been written.", { timeout: 4000 });
  }).toPass({ timeout: 30_000 });
}

test("a preview writes nothing, Sync now does what it said, a second look finds nothing to do, Stop leaves everything", async ({ page }) => {
  await open(page);
  await expect(main(page)).toContainText("New note from a file");
  await expect(main(page)).toContainText("New file from a note");
  expect(await readdir(folder)).toEqual([`${theirs}.md`]);
  expect(await sql(`SELECT 1 FROM "Note" WHERE "userId" = $1 AND "title" = $2`, [userId, theirs])).toHaveLength(0);

  await page.getByRole("button", { name: /^Sync now/ }).click();
  await expect(main(page)).toContainText("Synced.");
  expect((await readdir(folder)).sort()).toContain(`${mine}.md`);
  expect(await readFile(path.join(folder, `${mine}.md`), "utf8")).toContain("written in the app");
  const made = await sql(`SELECT "content" FROM "Note" WHERE "userId" = $1 AND "title" = $2`, [userId, theirs]);
  expect(made[0].content).toBe("# Written in Obsidian\n\nbody\n");

  await page.reload();
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(main(page)).toContainText("Everything is already in step");

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Stop syncing" }).click();
  await expect(main(page)).toContainText("Nothing is paired yet.");
  expect(await sql(`SELECT 1 FROM "NoteSync" WHERE "userId" = $1`, [userId])).toHaveLength(0);
  // Stop leaves every file as it was. In a whole run the account holds other notes too, so count these two, not the folder.
  expect(await readdir(folder)).toEqual(expect.arrayContaining([`${mine}.md`, `${theirs}.md`]));
});

test("a phone shows the card without overflow, light and dark", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }
});

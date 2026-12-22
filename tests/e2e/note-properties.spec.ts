import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";

/** Typed note properties (ROADMAP item 61): define one on a note, set it, see it kept, remove it. */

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

const made: string[] = [];
const names: string[] = [];
test.afterEach(async () => {
  const userId = await me();
  if (made.length) await sql(`DELETE FROM "Note" WHERE "id" = ANY($1::text[])`, [made.splice(0)]);
  if (names.length) await sql(`DELETE FROM "PropertyDefinition" WHERE "userId" = $1 AND "name" = ANY($2::text[])`, [userId, names.splice(0)]);
});

async function note(): Promise<string> {
  const id = randomUUID();
  await sql(`INSERT INTO "Note" ("id","userId","title","content","tags","updatedAt") VALUES ($1,$2,'Properties note','Some text.','{}',now())`, [id, await me()]);
  made.push(id);
  return id;
}
const propertiesOf = async (id: string) => (await sql(`SELECT "properties" FROM "Note" WHERE "id" = $1`, [id]))[0].properties as Record<string, unknown> | null;

/** A click before React has hydrated does nothing, so open the form until it shows. */
async function openAdd(page: Page) {
  const button = page.getByRole("button", { name: "+ Add a property" });
  await expect(async () => {
    if (await button.isVisible()) await button.click();
    await expect(page.getByLabel("Property name")).toBeVisible({ timeout: 500 });
  }).toPass();
}

test("a select property is added, set, kept after a reload and removed from every note", async ({ page }) => {
  const label = `Status ${randomUUID().slice(0, 6)}`;
  names.push(label);
  const id = await note();
  await page.goto(`/notes/${id}`);
  await openAdd(page);
  await page.getByLabel("Property name").fill(label);
  await page.getByLabel("Type").selectOption("select");
  await page.getByLabel("Options, separated by commas").fill("To read, Reading, Done");
  await page.getByRole("button", { name: "Add property" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Property added" })).toBeVisible();

  const select = page.getByLabel(label, { exact: true });
  await select.selectOption("Reading");
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  expect(await propertiesOf(id)).toEqual({ [label]: "Reading" });

  await page.reload();
  await expect(page.getByLabel(label, { exact: true })).toHaveValue("Reading");

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByText(`Manage ${label}`).click();
  await page.getByRole("button", { name: "Remove property" }).click();
  await expect(page.getByLabel(label, { exact: true })).toHaveCount(0);
  expect(await propertiesOf(id)).toEqual({});
});

test("a number that is not a number says so and changes nothing; a good one is kept", async ({ page }) => {
  const label = `Rating ${randomUUID().slice(0, 6)}`;
  names.push(label);
  const id = await note();
  await sql(`INSERT INTO "PropertyDefinition" ("id","userId","name","type","options") VALUES ($1,$2,$3,'number','{}')`, [randomUUID(), await me(), label]);
  await page.goto(`/notes/${id}`);
  const field = page.getByLabel(label, { exact: true });
  await expect(field).toBeVisible();
  await field.fill("4.5");
  await field.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  expect(await propertiesOf(id)).toEqual({ [label]: 4.5 });

  await field.fill("high");
  await field.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "not a number" })).toBeVisible();
  expect(await propertiesOf(id)).toEqual({ [label]: 4.5 });
});

test("on a 375px phone the properties box stays inside the page", async ({ page }) => {
  const label = "A fairly long property name for a phone";
  names.push(label);
  const id = await note();
  await sql(`INSERT INTO "PropertyDefinition" ("id","userId","name","type","options") VALUES ($1,$2,$3,'link','{}')`, [randomUUID(), await me(), label]);
  await sql(`UPDATE "Note" SET "properties" = $2::jsonb WHERE "id" = $1`, [id, JSON.stringify({ [label]: "https://example.org/" + "a".repeat(120) })]);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/notes/${id}`);
  await expect(page.getByLabel(label, { exact: true })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

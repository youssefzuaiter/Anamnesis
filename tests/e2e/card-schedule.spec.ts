import { test, expect, type Page } from "@playwright/test";
import { Client } from "pg";

/** The flashcard schedule (ROADMAP item 86), chosen in Settings and used by a review. The rows are made by SQL for the run's account and removed after. */
async function sql(statement: string, params: unknown[] = []) {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(statement, params)).rows as Record<string, unknown>[];
  } finally {
    await client.end();
  }
}

const code = `FS${`${Date.now()}`.slice(-5)}`;
let userId = "";
let course = "";
let card = "";

test.beforeEach(async () => {
  userId = (await sql(`SELECT "id" FROM "User" WHERE "email" LIKE 'e2e-%' ORDER BY "createdAt" DESC LIMIT 1`))[0].id as string;
  course = (await sql(`INSERT INTO "Course" ("id","userId","code","title","term","updatedAt") VALUES (gen_random_uuid(), $1, $2, 'Schedules', 'Fall 2026', now()) RETURNING "id"`, [userId, code]))[0].id as string;
  const note = (await sql(`INSERT INTO "Note" ("id","userId","courseId","title","content","tags","updatedAt") VALUES (gen_random_uuid(), $1, $2, $3, 'x', '{}', now()) RETURNING "id"`, [userId, course, `Schedules ${code}`]))[0].id;
  card = (await sql(`INSERT INTO "Flashcard" ("id","userId","noteId","question","answer","intervalDays","repetitions","lastReviewed","dueAt") VALUES (gen_random_uuid(), $1, $2, 'What is recall?', 'Remembering.', 10, 3, now() - interval '20 days', now() - interval '10 days') RETURNING "id"`, [userId, note]))[0].id as string;
});

test.afterEach(async () => {
  await sql(`DELETE FROM "CardReview" WHERE "cardId" = $1`, [card]);
  await sql(`DELETE FROM "Note" WHERE "userId" = $1 AND "courseId" = $2`, [userId, course]);
  await sql(`DELETE FROM "Course" WHERE "id" = $1`, [course]);
  await sql(`UPDATE "UserProfile" SET "cardSchedule" = NULL WHERE "userId" = $1`, [userId]);
});

const group = (page: Page) => page.getByRole("region", { name: "Flashcard schedule" });

test("the adaptive schedule is chosen in Settings, stays chosen, moves no card by itself, and decides the next grade", async ({ page }) => {
  await page.goto("/cards");
  await page.getByRole("link", { name: "How they are scheduled" }).click();
  await page.waitForURL("**/settings#card-schedule");
  await expect(group(page).getByRole("radio", { name: /^Classic/ })).toBeChecked();
  await group(page).getByRole("radio", { name: /^Adaptive/ }).check();
  await expect(group(page).getByRole("status")).toHaveText("Saved.");
  await page.reload();
  await expect(group(page).getByRole("radio", { name: /^Adaptive/ })).toBeChecked();
  expect((await sql(`SELECT "stability", "intervalDays" FROM "Flashcard" WHERE "id" = $1`, [card]))[0]).toEqual({ stability: null, intervalDays: 10 });

  await page.goto(`/cards?course=${course}`);
  await page.getByRole("button", { name: "Show answer" }).click();
  await page.getByRole("button", { name: "Good", exact: true }).click();
  await expect(page.getByText("That's the queue cleared.")).toBeVisible();
  const after = (await sql(`SELECT "stability", "difficulty", "intervalDays" FROM "Flashcard" WHERE "id" = $1`, [card]))[0];
  expect(after.stability).toBeGreaterThan(25); // ten days late and still known: more than the 25 the classic schedule gives
  expect(after.intervalDays).toBe(Math.round(after.stability as number));
});

test("a choice the server never got goes back to what it was, and says so", async ({ page }) => {
  await page.goto("/settings");
  await page.route("**/settings", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await group(page).getByRole("radio", { name: /^Adaptive/ }).click();
  await expect(group(page).getByRole("alert")).toHaveText("Could not reach the server. Try again.");
  await expect(group(page).getByRole("radio", { name: /^Classic/ })).toBeChecked();
});

for (const scheme of ["light", "dark"] as const) {
  test(`Settings and Cards fit a phone with the schedule on them (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 375, height: 812 });
    for (const path of ["/settings", "/cards"]) {
      await page.goto(path);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
  });
}

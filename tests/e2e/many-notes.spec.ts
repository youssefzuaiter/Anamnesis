import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { Client } from "pg";

/** An account with many notes (ROADMAP item 88): the graph opens, says what it leaves out, and keeps every drawn note on the board. */

async function sql(statement: string, params: unknown[] = []) {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(statement, params)).rows;
  } finally {
    await client.end();
  }
}
const email = () => readFileSync("tests/e2e/.auth/email.txt", "utf8").trim();
const MARK = "manynotes";

// 700 notes: note 1 is the oldest, and each of 2 to 700 links to the note a third of its number.
test.beforeAll(async () => {
  const [{ id }] = await sql(`SELECT "id" FROM "User" WHERE "email" = $1`, [email()]);
  await sql(
    `INSERT INTO "Note" ("id","userId","title","content","tags","updatedAt")
     SELECT gen_random_uuid(), $1, 'Bulk note ' || g, CASE WHEN g = 1 THEN 'only here: xylophone' ELSE 'text' END, ARRAY[$2], now() - (701 - g) * interval '1 hour'
     FROM generate_series(1, 700) g`,
    [id, MARK],
  );
  await sql(
    `INSERT INTO "EntityLink" ("id","userId","sourceType","sourceId","targetType","targetId")
     SELECT gen_random_uuid(), $1, 'note', a."id", 'note', b."id" FROM generate_series(2, 700) g
     JOIN "Note" a ON a."userId" = $1 AND a."title" = 'Bulk note ' || g
     JOIN "Note" b ON b."userId" = $1 AND b."title" = 'Bulk note ' || greatest(g / 3, 1)`,
    [id],
  );
});
test.afterAll(async () => {
  const [{ id }] = await sql(`SELECT "id" FROM "User" WHERE "email" = $1`, [email()]);
  await sql(`DELETE FROM "EntityLink" l USING "Note" n WHERE l."userId" = $1 AND n."id" = l."sourceId" AND $2 = ANY(n."tags")`, [id, MARK]);
  await sql(`DELETE FROM "Note" WHERE "userId" = $1 AND $2 = ANY("tags")`, [id, MARK]);
});

test("the graph draws 300 of them, all on the board, and says so", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  await page.goto("/notes/graph");
  await expect(page.getByRole("note")).toContainText("Only the 300 notes with the most links are drawn.");
  const board = page.locator("main svg").filter({ has: page.locator("circle") });
  await expect(board.locator("circle")).toHaveCount(300);

  const outside = await board.evaluate((svg) => {
    const frame = svg.getBoundingClientRect();
    return [...svg.querySelectorAll("circle")].filter((dot) => {
      const box = dot.getBoundingClientRect();
      return box.left < frame.left || box.right > frame.right || box.top < frame.top || box.bottom > frame.bottom;
    }).length;
  });
  expect(outside).toBe(0);
  expect(problems.filter((text) => text.includes("hydrat"))).toEqual([]);
});

test("a dot follows the pointer when dragged, and opens its note when clicked", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await page.goto("/notes/graph");
  const dot = page.locator("main svg g").filter({ has: page.locator("title", { hasText: /^Bulk note 1$/ }) }).last().locator("circle");
  await expect(dot).toBeVisible();
  const middle = async () => {
    const box = (await dot.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const from = await middle();
  await expect(async () => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y + 30, { steps: 4 });
    await page.mouse.up();
    const to = await middle();
    expect(Math.abs(to.x - from.x - 40)).toBeLessThan(3);
    expect(Math.abs(to.y - from.y - 30)).toBeLessThan(3);
  }).toPass();
  await dot.click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Bulk note 1", exact: true })).toBeVisible();
});

test("the palette finds a word that is only in the oldest note", async ({ page }) => {
  await page.goto("/notes");
  const field = page.getByLabel("Search or jump to");
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await expect(field).toBeVisible({ timeout: 500 });
  }).toPass();
  await field.fill("xylophone");
  await expect(page.getByRole("dialog").getByText("Bulk note 1", { exact: true })).toBeVisible();
});

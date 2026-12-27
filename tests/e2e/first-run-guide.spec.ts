import { randomUUID } from "node:crypto";
import { test as base, expect, type Page } from "@playwright/test";
import { Client } from "pg";

/** The first-run guide (ROADMAP item 83). Every test registers an account of its own: the shared one is not new. No test needs the model. */
async function sql(statement: string, params: unknown[] = []) {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(statement, params)).rows;
  } finally {
    await client.end();
  }
}

type Newcomer = { page: Page; userId: string };
const test = base.extend<{ newcomer: Newcomer }>({
  newcomer: async ({ browser }, run) => {
    const context = await browser.newContext({ baseURL: "http://localhost:3100", storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    const email = `guide-${randomUUID()}@test.local`;
    await page.goto("/register");
    await page.getByLabel("Name").fill("Deniz Test");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("a-long-enough-password");
    const invite = page.locator('input[name="inviteCode"]');
    if (await invite.count()) await invite.fill(process.env.REGISTRATION_CODE ?? "");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(welcome(page)).toBeVisible({ timeout: 30_000 });
    const [{ id }] = await sql(`SELECT "id" FROM "User" WHERE "email" = $1`, [email]);
    await run({ page, userId: id });
    await context.close();
    await sql(`DELETE FROM "User" WHERE "email" = $1`, [email]);
  },
});

const main = (page: Page) => page.locator("main");
const welcome = (page: Page) => main(page).getByRole("region", { name: "Welcome, Deniz" });
const steps = (page: Page) => main(page).getByRole("region", { name: "First steps" });
const tour = (page: Page) => main(page).getByRole("region", { name: "Tour" });
const strip = (page: Page) => main(page).getByRole("region", { name: "Sample data" });
const removal = (page: Page) => page.getByRole("dialog", { name: "Remove the sample data?" });
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Chooses a way to start and closes the tour. A press before React has hydrated does nothing, so it retries on the welcome card. */
async function start(page: Page, how: "Add sample data" | "Start empty", area?: "Work" | "Both") {
  if (area) {
    const button = welcome(page).getByRole("button", { name: area });
    await expect(async () => {
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true", { timeout: 500 });
    }).toPass();
  }
  await expect(async () => {
    if (await welcome(page).isVisible()) await welcome(page).getByRole("button", { name: how }).click({ timeout: 1000 });
    await expect(tour(page)).toBeVisible({ timeout: 5000 });
  }).toPass();
  await tour(page).getByRole("button", { name: "End tour" }).click();
  await expect(tour(page)).toHaveCount(0);
}

test("a new account chooses sample data, is shown round, and removes it all again", async ({ newcomer: { page, userId } }) => {
  await expect(welcome(page)).toContainText("5 tasks and 3 events around today");
  await expect(async () => {
    await welcome(page).getByRole("button", { name: "Work" }).click();
    await expect(welcome(page)).toContainText("1 project with a board", { timeout: 500 });
  }).toPass();
  await welcome(page).getByRole("button", { name: "School" }).click();
  await welcome(page).getByRole("button", { name: "Add sample data" }).click();

  await expect(tour(page)).toContainText("1 of 5");
  await expect(tour(page)).toBeFocused();
  await expect(page.locator('[data-tour="capture"]')).toHaveAttribute("data-tour-lit", "");
  for (const title of ["Notes", "Tasks", "Search or jump", "Assistant"]) {
    await tour(page).getByRole("button", { name: "Next" }).click();
    await expect(tour(page).getByRole("heading", { name: title })).toBeVisible();
  }
  await expect(page.locator("[data-tour-lit]").first()).toHaveAttribute("data-tour", "assistant");
  await tour(page).getByRole("button", { name: "Done" }).click();
  await expect(page).toHaveURL("http://localhost:3100/");
  await expect(page.locator("[data-tour-lit]")).toHaveCount(0);

  await expect(strip(page)).toContainText("6 notes, 5 tasks, 3 events, 1 course and 8 flashcards to look around with.");
  await expect(steps(page)).toContainText("0 of 5");
  await expect(main(page).getByRole("link", { name: /Psychology lecture/ })).toContainText("Sample");
  await page.goto("/notes");
  await expect(main(page).getByText("Sample", { exact: true })).toHaveCount(6);

  await page.goto("/");
  await expect(async () => {
    await strip(page).getByRole("button", { name: "Remove it" }).click();
    await expect(removal(page)).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(removal(page).getByRole("checkbox")).toHaveCount(0);
  await removal(page).getByRole("button", { name: "Remove sample data" }).click();
  await expect(main(page).getByText("Sample data removed.")).toBeVisible();
  await expect(strip(page)).toHaveCount(0);
  await expect(steps(page)).toBeVisible();
  expect(await sql(`SELECT 1 FROM "Note" WHERE "userId" = $1 UNION ALL SELECT 1 FROM "Task" WHERE "userId" = $1`, [userId])).toHaveLength(0);
  await page.reload();
  await expect(steps(page)).toBeVisible();
  await expect(welcome(page)).toHaveCount(0);
});

test("the practice note ticks its three things while they are done, and Today counts it", async ({ newcomer: { page } }) => {
  await start(page, "Start empty");
  await expect(strip(page)).toHaveCount(0);
  await steps(page).getByRole("button", { name: /Try the practice note/ }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);
  const card = main(page).getByRole("region", { name: "Three small things to try" });
  const text = main(page).locator('textarea[name="content"]');
  const done = card.getByText("(done)");
  await expect(text).toBeVisible();
  await expect(done).toHaveCount(0);

  // In the preview, which is open from the start.
  const box = main(page).locator("[data-preview] input[type=checkbox]");
  await expect(async () => {
    await box.click({ timeout: 1000 });
    await expect(done).toHaveCount(1, { timeout: 1000 });
  }).toPass();
  const now = await text.inputValue();
  await text.fill(now.replace("b^2$$", () => "b^2}$$"));
  await expect(done).toHaveCount(2);
  await expect(main(page).locator("[data-preview] .katex")).toBeVisible();
  await text.press("ControlOrMeta+End");
  await text.pressSequentially("[[Your f");
  await page.getByRole("option", { name: /Your first link/ }).click();
  await expect(done).toHaveCount(3);
  await expect(card).toContainText("You have it.");
  await expect(card).toContainText("Save it to tick this step on Today.");
  await main(page).getByRole("button", { name: "Save changes" }).click();
  await card.getByRole("link", { name: "Back to Today" }).click({ timeout: 30_000 });
  await expect(steps(page)).toContainText("1 of 5");
  await expect(strip(page)).toContainText("2 practice notes to look around with.");
});

test("an edited sample note is kept when asked, and loses its mark", async ({ newcomer: { page, userId } }) => {
  await start(page, "Add sample data", "Work");
  await sql(`UPDATE "Note" SET "content" = 'My own words' WHERE "userId" = $1 AND "title" = 'Launch checklist'`, [userId]);
  await page.reload();
  await expect(async () => {
    await strip(page).getByRole("button", { name: "Remove it" }).click();
    await expect(removal(page)).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(removal(page).getByRole("checkbox", { name: /Keep the sample note you edited/ })).toBeChecked();
  await expect(removal(page)).toContainText("“Launch checklist” becomes yours.");
  await removal(page).getByRole("button", { name: "Remove sample data" }).click();
  await expect(main(page).getByText("Sample data removed. 1 item is yours now.")).toBeVisible();
  await page.goto("/notes");
  await expect(main(page).getByRole("link", { name: /Launch checklist/ })).toBeVisible();
  await expect(main(page).getByText("Sample", { exact: true })).toHaveCount(0);
});

test("the list hides and comes back from Settings, which also adds and removes the sample data", async ({ newcomer: { page } }) => {
  await start(page, "Start empty");
  await steps(page).getByRole("button", { name: "Hide" }).click();
  await expect(main(page).getByText("Hidden. Settings can show it again.")).toBeVisible();
  await page.goto("/settings");
  const card = main(page).getByRole("region", { name: "Guide and sample data" });
  await expect(async () => {
    await card.getByRole("button", { name: "Add sample data" }).click({ timeout: 1000 });
    await expect(card).toContainText("There now: 6 notes", { timeout: 5000 });
  }).toPass();
  await card.getByRole("button", { name: "Remove sample data" }).click();
  await removal(page).getByRole("button", { name: "Remove sample data" }).click();
  await expect(card).toContainText("Sample data removed.");
  await card.getByRole("button", { name: "Show again" }).click();
  await expect(tour(page)).toBeVisible();
  await tour(page).press("Escape");
  await expect(tour(page)).toHaveCount(0);
  await expect(steps(page)).toBeVisible();
});

test("after two weeks Today asks once, and Keep it settles it", async ({ newcomer: { page, userId } }) => {
  await start(page, "Add sample data");
  await sql(`UPDATE "UserProfile" SET "sampleData" = jsonb_set("sampleData", '{addedAt}', to_jsonb((now() - interval '15 days')::text)) WHERE "userId" = $1`, [userId]);
  await page.reload();
  const question = main(page).getByRole("region", { name: "Do you still want the sample data?" });
  await expect(async () => {
    await question.getByRole("button", { name: "Keep it" }).click({ timeout: 1000 });
    await expect(main(page).getByText("Kept. You can remove it in Settings at any time.")).toBeVisible({ timeout: 3000 });
  }).toPass();
  await expect(question).toHaveCount(0);
  await expect(strip(page)).toBeVisible();
});

test("empty pages say what they are for, and the assistant asks only what notes can answer", async ({ newcomer: { page } }) => {
  await start(page, "Start empty");
  await expect(async () => {
    await steps(page).getByRole("button", { name: /Ask the assistant/ }).click();
    await expect(page.getByRole("complementary", { name: "Assistant" })).toContainText("No notes to answer from yet.", { timeout: 1000 });
  }).toPass();
  await page.goto("/collections");
  await expect(main(page).getByRole("link", { name: "Make a collection" })).toHaveAttribute("href", "/collections/new");
  await page.goto("/canvas");
  await expect(main(page).getByRole("button", { name: "Make a board" })).toBeVisible();
  await page.goto("/cards");
  await expect(main(page).getByRole("link", { name: "Write a note first" })).toBeVisible();

  await page.goto("/notes/new");
  const title = main(page).getByLabel("Note title");
  await expect(async () => {
    await title.fill("Thesis plan");
    await expect(title).toHaveValue("Thesis plan", { timeout: 500 });
  }).toPass();
  await main(page).locator('textarea[name="content"]').fill("Chapter one is about memory.");
  await main(page).getByRole("button", { name: "Create note" }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  await expect(async () => {
    await page.getByRole("button", { name: /^Ask/ }).first().click();
    await expect(page.getByRole("button", { name: "What does my note “Thesis plan” say?" })).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.goto("/cards");
  await expect(main(page).getByRole("button", { name: "Write a card" })).toBeVisible();
  await expect(main(page)).toContainText("It is kept with your newest note, “Thesis plan”.");
});

test("the welcome, the tour and the practice note fit a phone", async ({ newcomer: { page } }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await expect(async () => {
    if (await welcome(page).isVisible()) await welcome(page).getByRole("button", { name: "Add sample data" }).click({ timeout: 1000 });
    await expect(tour(page)).toBeVisible({ timeout: 5000 });
  }).toPass();
  for (let i = 0; i < 4; i++) {
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await tour(page).getByRole("button", { name: "Next" }).click();
  }
  // What the last stop talks about is not under the tour's own card.
  const [card, assistant] = [await tour(page).boundingBox(), await page.locator("#assistant-toggle-fab").boundingBox()];
  expect(card!.y + card!.height).toBeLessThanOrEqual(assistant!.y);
  await tour(page).getByRole("button", { name: "Done" }).click();
  await steps(page).getByRole("button", { name: /Try the practice note/ }).click();
  await expect(main(page).getByRole("region", { name: "Three small things to try" })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

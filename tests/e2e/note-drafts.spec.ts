import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { TEST_PASSWORD } from "./test-account";

/** Unsaved note text kept in the browser (ROADMAP item 77): closing, leaving, coming back, saving, discarding, signing out. */
const main = (page: Page) => page.locator("main");
const title = (page: Page) => page.locator('input[name="title"]');
const content = (page: Page) => page.locator('textarea[name="content"]');
const notice = (page: Page, name: "Unsaved text" | "Unfinished note") => page.getByRole("region", { name });
const drafts = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("anamnesis-draft:")).length);
const stored = (page: Page) => page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith("anamnesis-draft:")).map(([, value]) => value).join("\n"));

async function makeNote(page: Page, name: string, text: string): Promise<string> {
  await page.goto("/notes/new");
  await title(page).fill(name);
  await content(page).fill(text);
  await main(page).getByRole("button", { name: "Create note" }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);
  return page.url();
}

/** A click before React has hydrated does nothing, so it retries. */
async function edit(page: Page) {
  await expect(async () => {
    await main(page).getByRole("button", { name: /^edit$/i }).click();
    await expect(content(page)).toBeVisible({ timeout: 500 });
  }).toPass();
}
const save = async (page: Page) => {
  await main(page).getByRole("button", { name: "Save changes" }).click();
  await expect(main(page).getByText("Saved and re-indexed.")).toBeVisible();
};

async function lock(page: Page) {
  await page.getByRole("button", { name: "Lock", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Lock this note" });
  await dialog.getByLabel("Use a different password for this note").check();
  await dialog.getByLabel("Password for this note", { exact: true }).fill("correct horse battery");
  await dialog.getByLabel("Password again").fill("correct horse battery");
  await dialog.getByRole("button", { name: "Lock note" }).click();
  await expect(page.getByTestId("recovery-key")).toBeVisible();
}

test("text typed into a note survives a closed tab, and saving it leaves nothing behind", async ({ page, context }) => {
  const url = await makeNote(page, `Draft ${Date.now()}`, "The saved text.");
  expect(await drafts(page)).toBe(0);
  await edit(page);
  await content(page).fill("The saved text. And an hour of work.");
  await page.close();

  const again = await context.newPage();
  await again.goto(url);
  await expect(main(again)).toContainText("The saved text.");
  await expect(main(again)).not.toContainText("an hour of work");
  await notice(again, "Unsaved text").getByRole("button", { name: "Continue editing" }).click();
  await expect(content(again)).toHaveValue("The saved text. And an hour of work.");
  await expect(notice(again, "Unsaved text")).not.toContainText("changed since");
  await save(again);
  await expect(notice(again, "Unsaved text")).toHaveCount(0);
  await expect.poll(() => drafts(again)).toBe(0);
  await again.reload();
  await expect(main(again)).toContainText("an hour of work");
  await expect(notice(again, "Unsaved text")).toHaveCount(0);
});

test("leaving by a link or by Done keeps the text without a question; Discard asks and brings back the saved note", async ({ page }) => {
  const url = await makeNote(page, `Leave ${Date.now()}`, "Saved.");
  let asked = 0;
  page.on("dialog", (dialog) => { asked += 1; void dialog.accept(); });
  await edit(page);
  await content(page).fill("Typed, then a link was clicked.");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Tasks" }).click();
  await page.waitForURL(/\/tasks$/);
  await page.goto(url);
  await edit(page);
  await expect(content(page)).toHaveValue("Typed, then a link was clicked.");
  await main(page).getByRole("button", { name: "Done" }).click();
  await expect(notice(page, "Unsaved text")).toBeVisible();
  expect(asked).toBe(0);
  await notice(page, "Unsaved text").getByRole("button", { name: "Discard" }).click();
  await expect(notice(page, "Unsaved text")).toHaveCount(0);
  expect(asked).toBe(1);
  await edit(page);
  await expect(content(page)).toHaveValue("Saved.");
  expect(await drafts(page)).toBe(0);
});

test("every field comes back, and the project and tags are saved with it", async ({ page }) => {
  const stamp = Date.now();
  await page.goto("/projects");
  await title(page).fill(`Project ${stamp}`);
  await main(page).getByRole("button", { name: /create project/i }).click();
  await expect(main(page).getByRole("link", { name: new RegExp(`Project ${stamp}`) })).toBeVisible();
  const url = await makeNote(page, `Fields ${stamp}`, "Text.");
  await edit(page);
  await title(page).fill(`Renamed ${stamp}`);
  await page.locator('input[name="tags"]').fill("alpha, beta");
  await page.getByLabel("Favorite").check();
  await page.locator('select[name="projectId"]').selectOption({ label: `Project ${stamp}` });
  await expect(main(page).getByText("Not saved yet.")).toBeVisible();
  await page.reload();
  await notice(page, "Unsaved text").getByRole("button", { name: "Continue editing" }).click();
  await expect(title(page)).toHaveValue(`Renamed ${stamp}`);
  await expect(page.locator('input[name="tags"]')).toHaveValue("alpha, beta");
  await expect(page.getByLabel("Favorite")).toBeChecked();
  await expect(page.locator('select[name="projectId"] option:checked')).toHaveText(`Project ${stamp}`);
  await save(page);
  await expect(page.locator('select[name="projectId"] option:checked')).toHaveText(`Project ${stamp}`);
  await page.goto(url);
  await expect(main(page).getByRole("heading", { level: 1 })).toContainText(`Renamed ${stamp}`);
  await expect(main(page)).toContainText(`Project ${stamp}`);
  await expect(main(page)).toContainText("#beta");
});

test("text typed while a save is under way is still unsaved afterwards", async ({ page }) => {
  await makeNote(page, `During ${Date.now()}`, "One.");
  await edit(page);
  await content(page).fill("Two.");
  await page.route("**/notes/*", async (route) => {
    if (route.request().method() === "POST") await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await main(page).getByRole("button", { name: "Save changes" }).click();
  await content(page).fill("Two. Three.");
  await expect(main(page).getByRole("button", { name: "Save changes" })).toBeEnabled({ timeout: 15_000 });
  await expect(main(page).getByText("Not saved yet.")).toBeVisible();
  await page.unroute("**/notes/*");
  await page.reload();
  await expect(main(page)).toContainText("Two.");
  await notice(page, "Unsaved text").getByRole("button", { name: "Continue editing" }).click();
  await expect(content(page)).toHaveValue("Two. Three.");
  await expect(notice(page, "Unsaved text")).not.toContainText("changed since");
});

test("a note changed elsewhere since says so before the older text replaces it", async ({ page, context }) => {
  const url = await makeNote(page, `Stale ${Date.now()}`, "First.");
  await edit(page);
  await content(page).fill("First, from the forgotten tab.");
  await expect.poll(() => drafts(page)).toBe(1);
  await page.goto("/tasks");
  const other = await (await context.browser()!.newContext({ storageState: await context.storageState() })).newPage();
  await other.addInitScript(() => localStorage.clear());
  await other.goto(url);
  await edit(other);
  await content(other).fill("First, from the other device.");
  await save(other);
  await other.context().close();
  await page.goto(url);
  await notice(page, "Unsaved text").getByRole("button", { name: "Continue editing" }).click();
  const changed = page.getByRole("region", { name: "Changed somewhere else" });
  await expect(changed).toContainText("First, from the other device.");
  page.once("dialog", (dialog) => void dialog.accept());
  await changed.getByRole("button", { name: "Use the newer version" }).click();
  await expect(content(page)).toHaveValue("First, from the other device.");
});

test("a new note never created is offered next time; creating it clears it, and a template alone is not kept", async ({ page }) => {
  const name = `Unfinished ${Date.now()}`;
  await page.goto("/notes/new");
  await title(page).fill(name);
  await content(page).fill("Half a thought");
  await page.goto("/notes/new");
  await expect(title(page)).toHaveValue("");
  await expect(notice(page, "Unfinished note")).toContainText(name);
  // Starting something else hides the offer and leaves the older one alone.
  await title(page).fill("Something else");
  await expect(notice(page, "Unfinished note")).toHaveCount(0);
  await title(page).fill("");
  await notice(page, "Unfinished note").getByRole("button", { name: "Continue it" }).click();
  await expect(content(page)).toHaveValue("Half a thought");
  await main(page).getByRole("button", { name: "Create note" }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);
  await expect(main(page)).toContainText("Half a thought");
  await expect.poll(() => drafts(page)).toBe(0);
  await page.goto("/notes/new?template=lecture");
  await expect(content(page)).not.toHaveValue("");
  await page.goto("/notes/new");
  await expect(title(page)).toBeVisible();
  expect(await drafts(page)).toBe(0);
});

test("a save the server refuses keeps the text", async ({ page }) => {
  const url = await makeNote(page, `Refused ${Date.now()}`, "Ok.");
  await edit(page);
  await content(page).fill("y".repeat(100_001));
  await main(page).getByRole("button", { name: "Save changes" }).click();
  await expect(main(page).getByRole("alert")).toBeVisible();
  await page.goto(url);
  await expect(notice(page, "Unsaved text")).toBeVisible();
});

test("a browser that cannot keep the text says so and asks before Done", async ({ page }) => {
  await makeNote(page, `Full ${Date.now()}`, "Ok.");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };
  });
  await edit(page);
  await content(page).fill("Nowhere to put this");
  await expect(main(page).getByText("This browser cannot keep a copy")).toBeVisible();
  page.once("dialog", (dialog) => void dialog.dismiss());
  await main(page).getByRole("button", { name: "Done" }).click();
  await expect(content(page)).toHaveValue("Nowhere to put this");
});

test("deleting the note, or locking it, leaves none of its text in the browser", async ({ page }) => {
  const url = await makeNote(page, `Gone ${Date.now()}`, "Ok.");
  await edit(page);
  await content(page).fill("private words");
  await expect.poll(() => stored(page)).toContain("private words");
  page.once("dialog", (dialog) => void dialog.accept());
  await main(page).getByRole("button", { name: "Delete", exact: true }).click();
  await page.waitForURL(/\/notes$/);
  expect(await stored(page)).not.toContain("private words");

  await makeNote(page, `Locked draft ${Date.now()}`, "Ok.");
  expect(page.url()).not.toBe(url);
  await edit(page);
  await content(page).fill("secret words");
  await expect.poll(() => stored(page)).toContain("secret words");
  await lock(page);
  // Closed right here, with the editor still open behind the dialog, it must not be written out again.
  await page.goto("/tasks");
  expect(await stored(page)).not.toContain("secret words");
});

test("a second tab with nothing typed in it leaves the first tab's text alone", async ({ page, context }) => {
  const url = await makeNote(page, `Two tabs ${Date.now()}`, "Ok.");
  const idle = await context.newPage();
  await idle.goto(url);
  await edit(idle);
  await edit(page);
  await content(page).fill("typed in the first tab");
  await expect.poll(() => stored(page)).toContain("typed in the first tab");
  await idle.goto("/tasks");
  expect(await stored(page)).toContain("typed in the first tab");
});

test("a note locked in one tab is not written out again by another tab that still has it open", async ({ page, context }) => {
  const url = await makeNote(page, `Two tabs locked ${Date.now()}`, "Ok.");
  const other = await context.newPage();
  await other.goto(url);
  await edit(other);
  await content(other).fill("secret in the other tab");
  await expect.poll(() => stored(other)).toContain("secret in the other tab");
  await lock(page);
  expect(await stored(page)).not.toContain("secret in the other tab");
  await content(other).fill("secret in the other tab, and more");
  await expect(main(other).getByText("This browser cannot keep a copy")).toBeVisible();
  other.once("dialog", (dialog) => void dialog.accept());
  await other.goto("/tasks");
  expect(await stored(page)).not.toContain("secret in the other tab");
});

test("signing out asks when text is unsaved: staying keeps it, leaving deletes it, and it works again after signing in", async ({ browser }) => {
  // A session of its own: signing out the shared one would sign the rest of the suite out.
  const context = await browser.newContext({ baseURL: "http://localhost:3100", storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  const signIn = async () => {
    await page.getByLabel("Email").fill(readFileSync("tests/e2e/.auth/email.txt", "utf8").trim());
    await page.getByLabel("Password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("http://localhost:3100/");
  };
  await page.goto("/login");
  await signIn();
  await makeNote(page, `Bye ${Date.now()}`, "Ok.");
  await edit(page);
  await content(page).fill("not saved");
  await expect.poll(() => drafts(page)).toBe(1);
  const out = page.getByRole("button", { name: "Sign out" }).first();
  let text = "";
  page.once("dialog", (dialog) => { text = dialog.message(); void dialog.dismiss(); });
  await out.click();
  expect(text).toContain("an unsaved note");
  await expect(content(page)).toHaveValue("not saved");
  expect(await drafts(page)).toBe(1);
  page.once("dialog", (dialog) => void dialog.accept());
  await out.click();
  await page.waitForURL(/\/login/);
  expect(await drafts(page)).toBe(0);
  await signIn();
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Notes" }).click();
  await page.getByRole("link", { name: /^new note/i }).first().click();
  await title(page).fill("After signing in");
  await expect.poll(() => drafts(page)).toBe(1);
  await context.close();
});

test("on a phone the notices fit the screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const url = await makeNote(page, `Phone ${"long name ".repeat(12)}${Date.now()}`, "Ok.");
  await edit(page);
  await content(page).fill("typed on a phone");
  await page.goto(url);
  await expect(notice(page, "Unsaved text")).toBeVisible();
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  expect(await fits()).toBe(true);
  await notice(page, "Unsaved text").getByRole("button", { name: "Continue editing" }).click();
  await expect(notice(page, "Unsaved text")).toBeVisible();
  expect(await fits()).toBe(true);
});

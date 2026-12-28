import { randomUUID } from "node:crypto";
import path from "node:path";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { AxeResults } from "axe-core";
import { test, expect, type Browser, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";
import { openNoteMore, openNoteTab } from "./note-page";
import { pageRoutes } from "./routes";

/**
 * axe over every page, in both themes, on a desktop and on a phone (ROADMAP item 90). The list of pages is read from `src/app`, so a new one is
 * checked without being added here; a page that takes an id must say below which row it opens. An account of its own, so that nothing another spec
 * left behind decides what is on the pages.
 */
const AXE = readFileSync(createRequire(__filename).resolve("axe-core/axe.min.js"), "utf8");
// One rule is off in scan(): label-content-name-mismatch, which axe calls experimental. A calendar block shows "09:30–10:30" and says "09:30 to 10:30"
// on purpose, and its name still starts with its title, which is what a person speaking to the computer would say.
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SIZES = { desktop: { width: 1280, height: 900 }, phone: { width: 375, height: 812 } };
const ROUTES = pageRoutes(path.join(process.cwd(), "src", "app"), "[id]");
const SIGNED_OUT = ["/login", "/register"];

/** What `[id]` is, by the folder before it. */
const ids: Record<string, string> = {};
let userId: string;
let state: Awaited<ReturnType<import("@playwright/test").BrowserContext["storageState"]>>;

async function sql(statement: string, params: unknown[] = []) {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(statement, params)).rows;
  } finally {
    await client.end();
  }
}

const RICH = `## Every kind of block
Text with **bold**, a [link](https://example.com), \`inline code\`, $E = mc^2$, #a-tag [[Not written yet]] and a cited work [@vaswani2017].

> [!note] A note
> Body text.

> [!tip] A tip
> Body text.

> [!warning] A warning
> Body text.

> [!danger] A danger
> Body text.

> [!note]- A toggle
> Hidden text.

- [ ] An open box
- [x] A ticked one

| Left | A long heading in the middle | Another long heading | And one more to the right |
| --- | --- | --- | --- |
| unbreakable_name_number_one | unbreakable_name_number_two | unbreakable_name_number_three | 4 |

\`\`\`python
def loss(x: float) -> float:  # a comment
    return max(0.0, x) + len("text")  # long enough to run off the side of the block, on a desktop as well as on a phone
\`\`\`

$$
\\int_0^1 x^2 + x^3 + x^4 + x^5 + x^6 + x^7 + x^8 + x^9 + x^{10} + x^{11} + x^{12} + x^{13} + x^{14} \\, dx = 1
$$
`;

/** One of everything the sample data does not have. */
async function fill() {
  const one = async (kind: string) => (await sql(`SELECT "id" FROM "${kind}" WHERE "userId" = $1 ORDER BY "createdAt", "id" LIMIT 1`, [userId]))[0].id as string;
  const add = async (table: string, row: Record<string, unknown>) => {
    const full = { id: randomUUID(), userId, ...row };
    const keys = Object.keys(full);
    await sql(`INSERT INTO "${table}" (${keys.map((key) => `"${key}"`)}) VALUES (${keys.map((_, i) => `$${i + 1}`)})`, Object.values(full));
    return full.id;
  };
  const updatedAt = new Date();
  ids.courses = await one("Course");
  ids.projects = await one("Project");
  ids.tasks = await one("Task");
  ids.calendar = await one("Event");
  await add("PropertyDefinition", { name: "Stage", type: "select", options: ["To read", "Reading", "Done"] });
  await add("PropertyDefinition", { name: "When", type: "date", options: [] });
  const properties = JSON.stringify({ Stage: "Reading", When: new Date().toISOString().slice(0, 10) });
  ids.notes = await add("Note", { title: "Every kind of block", content: RICH, tags: ["a-tag"], isFavorite: true, courseId: ids.courses, properties, updatedAt });
  await add("NoteVersion", { noteId: ids.notes, title: "Every kind of block", content: "An older text." });
  await add("Attachment", { noteId: ids.notes, filename: "board.png", mimeType: "image/png", byteSize: 1000, storageKey: `none-${randomUUID()}`, readText: "Words in a photo", readAt: updatedAt });
  await add("Note", { title: "In the trash", content: "x", tags: [], updatedAt, deletedAt: updatedAt });
  ids.goals = await add("Goal", { title: "Finish the term well", category: "University", progress: 40, targetDate: updatedAt, updatedAt });
  await add("Task", { title: "Late and urgent", status: "todo", priority: "high", tags: ["a-tag"], goalId: ids.goals, dueDate: new Date(Date.now() - 3 * 86_400_000), updatedAt });
  await add("Task", { title: "Finished", status: "completed", priority: "low", tags: [], goalId: ids.goals, completedAt: updatedAt, updatedAt });
  ids.table = randomUUID();
  ids.week = randomUUID();
  const view = (id: string, name: string, view: string) => ({ id, name, view, groupBy: "Stage", dateBy: "When", columns: ["Stage"] });
  ids.collections = await add("Collection", { name: "Reading", view: "board", groupBy: "Stage", columns: [], views: JSON.stringify([view(ids.table, "Table", "table"), view(ids.week, "Week", "week")]), updatedAt });
  ids.canvas = await add("Canvas", { name: "A board", updatedAt });
  const card = (row: Record<string, unknown>) => add("CanvasCard", { canvasId: ids.canvas, y: 40, ...row });
  const from = await card({ kind: "note", refId: ids.notes, x: 40 });
  const to = await card({ kind: "task", refId: ids.tasks, x: 340 });
  await card({ kind: "text", text: "A thought", x: 640 });
  await add("CanvasLine", { canvasId: ids.canvas, fromId: from, toId: to, label: "leads to" });
  ids.references = await add("Reference", { key: "vaswani2017", type: "article", title: "Attention is all you need", year: 2017, readStatus: "reading", updatedAt });
  await add("CalendarSubscription", { name: "Timetable", url: "https://example.com/a.ics", lastError: "The calendar did not answer." });
  await add("StudySession", { courseId: ids.courses, seconds: 3600 });
  await add("AuditEvent", { actorType: "assistant", action: "create_task", entityType: "task", entityId: ids.tasks });
  const conversationId = await add("Conversation", { title: "When is it?", updatedAt });
  const citation = { index: 1, sourceType: "note", sourceId: ids.notes, title: "Every kind of block", excerpt: "Text with bold", page: null, photo: "board.png", similarity: 0.7 };
  await add("Message", { conversationId, role: "user", content: "When is it?" });
  await add("Message", { conversationId, role: "assistant", content: "On Friday [1].", citations: JSON.stringify([citation]), createdAt: new Date(Date.now() + 1000) });
  ids.ai = conversationId;
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ baseURL: "http://localhost:3100", storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  const email = `axe-${randomUUID()}@test.local`;
  await page.goto("/register");
  await page.getByLabel("Name").fill("Deniz Test");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("a-long-enough-password");
  const invite = page.locator('input[name="inviteCode"]');
  if (await invite.count()) await invite.fill(process.env.REGISTRATION_CODE ?? "");
  await page.getByRole("button", { name: "Create account" }).click();
  const welcome = page.getByRole("region", { name: "Welcome, Deniz" });
  await expect(welcome).toBeVisible({ timeout: 30_000 });
  userId = (await sql(`SELECT "id" FROM "User" WHERE "email" = $1`, [email]))[0].id;
  await expect(async () => {
    await welcome.getByRole("button", { name: "Both" }).click();
    await expect(welcome.getByRole("button", { name: "Both" })).toHaveAttribute("aria-pressed", "true", { timeout: 500 });
  }).toPass();
  await welcome.getByRole("button", { name: "Add sample data" }).click();
  await page.getByRole("region", { name: "Tour" }).getByRole("button", { name: "End tour" }).click();
  await expect(page.getByRole("region", { name: "Sample data" })).toBeVisible();
  await fill();
  state = await context.storageState();
  await context.close();
});

test.afterAll(async () => {
  if (userId) await sql(`DELETE FROM "User" WHERE "id" = $1`, [userId]);
});

/** Every failure on the page as it is now, one line each: where it is, and what axe measured. */
async function scan(page: Page, label: string): Promise<string[]> {
  // Through the browser's own debugger, which the page's Content-Security-Policy does not reach.
  await page.evaluate(AXE);
  const results = await page.evaluate(async (tags) => {
    // The badge `next dev` draws is not the app's.
    const axe = (window as unknown as { axe: { run(context: unknown, options: unknown): Promise<AxeResults> } }).axe;
    return axe.run({ exclude: [["nextjs-portal"]] }, { runOnly: tags, resultTypes: ["violations"], rules: { "label-content-name-mismatch": { enabled: false } } });
  }, TAGS);
  return results.violations.flatMap((rule) =>
    rule.nodes.map((node) => `${label} | ${rule.id} | ${node.target.join(" ")} | ${(node.failureSummary ?? "").split("\n").slice(1).join(" ").trim()}`),
  );
}

/** Loads the page once in each theme, opens what `prepare` says, and measures it at each size. */
async function everyLook(page: Page, address: string, prepare?: (page: Page) => Promise<void>, sizes = Object.keys(SIZES) as (keyof typeof SIZES)[]): Promise<string[]> {
  const found: string[] = [];
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const response = await page.goto(address);
    expect(response?.status()).toBe(200);
    // Without this, a page that kept the light theme would pass as a dark one.
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    await page.waitForLoadState("networkidle");
    for (const size of sizes) {
      await page.setViewportSize(SIZES[size]);
      if (size === sizes[0]) await prepare?.(page);
      found.push(...(await scan(page, `${size} ${colorScheme}`)));
    }
  }
  return found;
}

const open = async (browser: Browser, signedIn = true) =>
  (await browser.newContext({ baseURL: "http://localhost:3100", storageState: signedIn ? state : { cookies: [], origins: [] } })).newPage();

for (const route of ROUTES) {
  test(`${route} has no failure axe can see`, async ({ browser }) => {
    const parent = route.split("/")[1];
    const page = await open(browser, !SIGNED_OUT.includes(route));
    if (route.includes("[id]")) expect(ids[parent], `say in fill() which row ${route} opens`).toBeTruthy();
    expect(await everyLook(page, route.replace("[id]", ids[parent]))).toEqual([]);
    await page.context().close();
  });
}

/** What a page does not show until something is pressed or asked for. */
const retry = (page: Page, press: () => Promise<void>, shown: Locator) =>
  expect(async () => {
    if (!(await shown.isVisible())) await press();
    await expect(shown).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });

const OPENED: { name: string; address: () => string; prepare?: (page: Page) => Promise<void>; sizes?: (keyof typeof SIZES)[] }[] = [
  ...(["Links", "Cards", "Tools", "Files"] as const).map((tab) => ({
    name: `the ${tab} tab of a note`,
    address: () => `/notes/${ids.notes}`,
    prepare: (page: Page) => openNoteTab(page, tab),
  })),
  {
    name: "a note being edited",
    address: () => `/notes/${ids.notes}`,
    prepare: (page) => retry(page, () => page.locator("main").getByRole("button", { name: "Edit", exact: true }).click(), page.locator('textarea[name="content"]')),
  },
  { name: "the note actions under More", address: () => `/notes/${ids.notes}`, prepare: openNoteMore },
  {
    name: "the command palette",
    address: () => "/",
    prepare: (page) => retry(page, () => page.keyboard.press("ControlOrMeta+k"), page.getByRole("dialog", { name: "Command palette" })),
  },
  {
    name: "the phone menu",
    address: () => "/",
    sizes: ["phone"],
    // Not a click at its place: the badge of `next dev` covers it there.
    prepare: (page) => retry(page, () => page.getByRole("button", { name: "More", exact: true }).dispatchEvent("click"), page.getByRole("dialog", { name: "More" })),
  },
  { name: "the calendar's week", address: () => "/calendar?view=week" },
  { name: "the calendar's day", address: () => "/calendar?view=day" },
  { name: "a collection's table", address: () => `/collections/${ids.collections}?view=${ids.table}` },
  { name: "a collection's week", address: () => `/collections/${ids.collections}?view=${ids.week}` },
  { name: "an answer of the assistant", address: () => `/ai?c=${ids.ai}` },
  { name: "search results", address: () => "/search?q=memory" },
];

for (const { name, address, prepare, sizes } of OPENED) {
  test(`${name} has no failure axe can see`, async ({ browser }) => {
    const page = await open(browser);
    expect(await everyLook(page, address(), prepare, sizes)).toEqual([]);
    await page.context().close();
  });
}

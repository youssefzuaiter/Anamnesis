import { test, expect, type Page } from "@playwright/test";
import { Client } from "pg";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { openNoteTab } from "./note-page";

/**
 * Assertions read `main`, never `body`. `body.textContent` includes script
 * contents — among them Next's RSC flight payload, which retains props of
 * pages visited earlier in the session, so a deleted item can appear to still
 * be listed. `innerText` also returns rendered text, so anything styled
 * uppercase comes back uppercased; match case-insensitively.
 */
function main(page: Page) {
  return page.locator("main");
}

async function mainText(page: Page): Promise<string> {
  return (await main(page).innerText()).toLowerCase();
}

test("dashboard greets the signed-in user", async ({ page }) => {
  await page.goto("/");
  await expect(main(page).getByRole("heading", { level: 1 })).toContainText(
    /e2e/i,
  );
});

test("a note can be written, read back as Markdown, and found again", async ({
  page,
}) => {
  const title = `Gradient descent ${Date.now()}`;

  await page.goto("/notes/new");
  await page.fill('input[name="title"]', title);
  await page.fill(
    'textarea[name="content"]',
    "# Heading\n\nGradient descent steps against the gradient.\n\n- learning rate\n- convergence\n",
  );
  // The dashboard shell puts <aside> before <main>, so a bare
  // button[type=submit] selector would hit the sidebar's sign-out button.
  await main(page).getByRole("button", { name: /create note/i }).click();

  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);

  // Reading view renders Markdown rather than showing raw text.
  await expect(main(page).getByRole("heading", { name: "Heading" })).toBeVisible();
  await expect(main(page).getByRole("listitem").first()).toContainText(
    "learning rate",
  );

  await page.goto("/notes");
  expect(await mainText(page)).toContain(title.toLowerCase());
});

test("editing a note records a restorable version", async ({ page }) => {
  const title = `Versioned ${Date.now()}`;

  await page.goto("/notes/new");
  await page.fill('input[name="title"]', title);
  await page.fill('textarea[name="content"]', "The original wording.");
  await main(page).getByRole("button", { name: /create note/i }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);

  const noteUrl = page.url();

  await main(page).getByRole("button", { name: /^edit$/i }).click();
  await page.fill('textarea[name="content"]', "Overwritten by accident.");
  await main(page).getByRole("button", { name: /save changes/i }).click();
  // The whole message: help text on this page also says "saved", so a looser match passes before the save has ended.
  await expect(main(page).getByText("Saved and re-indexed.")).toBeVisible();

  await page.goto(`${noteUrl}/history`);
  expect(await mainText(page)).toContain("restore");

  page.once("dialog", (dialog) => dialog.accept());
  await main(page).getByRole("button", { name: /restore/i }).first().click();

  await page.waitForURL(noteUrl);
  expect(await mainText(page)).toContain("the original wording");
});

test("a task can be created, tagged, and completed", async ({ page }) => {
  const title = `Read chapter ${Date.now()}`;

  await page.goto("/tasks");
  await page.fill('input[name="title"]', title);
  await page.fill('input[name="tags"]', "e2e-tag");
  await main(page).getByRole("button", { name: /add task|create task/i }).click();

  await expect(main(page)).toContainText(title);
  expect(await mainText(page)).toContain("e2e-tag");

  // The tag filter narrows to it.
  await page.goto("/tasks?tag=e2e-tag");
  await expect(main(page)).toContainText(title);
});

test("the trash restores a deleted note", async ({ page }) => {
  const title = `Doomed ${Date.now()}`;

  await page.goto("/notes/new");
  await page.fill('input[name="title"]', title);
  await page.fill('textarea[name="content"]', "Delete me and bring me back.");
  await main(page).getByRole("button", { name: /create note/i }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);

  await main(page).getByRole("button", { name: /^edit$/i }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await main(page).getByRole("button", { name: /delete/i }).click();

  await page.waitForURL(/\/notes$/);
  expect(await mainText(page)).not.toContain(title.toLowerCase());

  await page.goto("/trash");
  await expect(main(page)).toContainText(title);
  await main(page)
    .getByRole("listitem")
    .filter({ hasText: title })
    .getByRole("button", { name: /restore/i })
    .click();

  await expect(main(page)).not.toContainText(title);
  await page.goto("/notes");
  expect(await mainText(page)).toContain(title.toLowerCase());
});

test("a course computes what is needed on the remaining work", async ({
  page,
}) => {
  const code = `E2E${Date.now().toString().slice(-5)}`;

  await page.goto("/courses");
  await page.fill('input[name="code"]', code);
  await page.fill('input[name="title"]', "Test Course");
  await main(page).getByRole("button", { name: /add course/i }).click();

  await main(page).getByRole("link", { name: new RegExp(code) }).click();
  await page.waitForURL(/\/courses\/[0-9a-f-]{36}$/);

  await page.fill('input[name="title"]', "Midterm");
  await page.fill('input[name="weight"]', "30");
  await page.fill('input[name="score"]', "72");
  await main(page).getByRole("button", { name: /add assessment/i }).click();

  await expect(main(page)).toContainText("Midterm");
  // 30% of the course banked at 72% = 21.6 points, average 72%.
  expect(await mainText(page)).toContain("72.0%");
});

test("a task due today appears under Due now on the dashboard", async ({
  page,
}) => {
  const title = `Submit assignment ${Date.now()}`;
  const today = new Date().toISOString().slice(0, 10);

  await page.goto("/tasks");
  await page.fill('input[name="title"]', title);
  await page.fill('input[name="dueDate"]', today);
  await main(page).getByRole("button", { name: /add task|create task/i }).click();
  await expect(main(page)).toContainText(title);

  // Reminders is a client component that polls on mount, so no reload is
  // needed — but it does need a moment for that first fetch to resolve.
  await page.goto("/");
  await expect(main(page).getByText(/due now/i)).toBeVisible();
  await expect(main(page)).toContainText(title);
});

test("a file can be attached to a note and removed again", async ({
  page,
}) => {
  const title = `Lecture slides ${Date.now()}`;

  await page.goto("/notes/new");
  await page.fill('input[name="title"]', title);
  await page.fill('textarea[name="content"]', "See attached slides.");
  await main(page).getByRole("button", { name: /create note/i }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);

  await openNoteTab(page, "Files");
  await page
    .getByLabel("File to attach")
    .setInputFiles({
      name: "slides.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Week 3: recursion and induction."),
    });
  await main(page).getByRole("button", { name: /^attach$/i }).click();

  const row = main(page).getByRole("listitem").filter({ hasText: "slides.txt" });
  await expect(row).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: /remove/i }).click();
  await expect(main(page)).not.toContainText("slides.txt");
});

test("selected notes can be bulk-tagged, then bulk-deleted", async ({
  page,
}) => {
  const stamp = Date.now();
  const titleA = `Bulk A ${stamp}`;
  const titleB = `Bulk B ${stamp}`;
  const tag = `bulk-${stamp}`;

  for (const title of [titleA, titleB]) {
    await page.goto("/notes/new");
    await page.fill('input[name="title"]', title);
    await page.fill('textarea[name="content"]', "Note content.");
    await main(page).getByRole("button", { name: /create note/i }).click();
    await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);
  }

  await page.goto("/notes");
  await page.getByLabel(`Select ${titleA}`).check();
  await page.getByLabel(`Select ${titleB}`).check();

  await page.getByLabel("Tag to add").fill(tag);
  await main(page).getByRole("button", { name: /^tag$/i }).click();
  await expect(main(page)).toContainText(/tagged 2 notes/i);

  await page.goto(`/notes?tag=${tag}`);
  await expect(main(page)).toContainText(titleA);
  await expect(main(page)).toContainText(titleB);

  await page.getByLabel(`Select ${titleA}`).check();
  page.once("dialog", (dialog) => dialog.accept());
  await main(page).getByRole("button", { name: /^delete$/i }).click();
  await expect(main(page)).toContainText(/moved 1 note/i);

  await page.reload();
  expect(await mainText(page)).not.toContain(titleA.toLowerCase());
  expect(await mainText(page)).toContain(titleB.toLowerCase());
});

test("rebuilding the search index reports how many items were indexed", async ({
  page,
}) => {
  // A rebuild re-embeds everything the shared account owns, one item at a time, through the local
  // model; on CI's CPU-only runner that outgrew 30 s as the suite grew (it failed at 31 s on main).
  test.setTimeout(process.env.CI ? 180_000 : 60_000);
  await page.goto("/settings");
  await main(page).getByRole("button", { name: /rebuild search index/i }).click();
  await expect(main(page)).toContainText(/rebuilt \d+ items/i, {
    timeout: process.env.CI ? 150_000 : 30_000,
  });
});

test("an assistant thread is saved and survives a reload", async ({
  page,
}) => {
  // Local CPU inference is slow, and CI (a shared, GPU-less runner) is
  // slower again — the default per-test timeout (60s, playwright.config.ts)
  // is tuned for everything else in this file, not for local model inference.
  test.setTimeout(process.env.CI ? 180_000 : 90_000);

  const question = `What tags do my tasks have, as of ${Date.now()}?`;

  await page.goto("/ai");
  await page.getByLabel("Ask your workspace").fill(question);
  await main(page).getByRole("button", { name: /^ask$/i }).click();

  // Sending clears the input, so the "Ask" button going back to enabled is
  // not a signal of anything — it's disabled again purely because the input
  // is now empty. The thread appearing in the sidebar only happens after the
  // full round trip (streaming finished, then the route's own finally block
  // persists the answer and the client calls router.refresh()), so it's the
  // right thing to wait on, and it's what's actually under test here — not
  // the model's wording.
  const thread = main(page).getByRole("link", { name: new RegExp(question.slice(0, 30)) });
  await expect(thread).toBeVisible({
    timeout: process.env.CI ? 170_000 : 60_000,
  });
  const threadHref = await thread.getAttribute("href");

  await page.goto("/ai");
  await expect(
    main(page).getByRole("link", { name: new RegExp(question.slice(0, 30)) }),
  ).toBeVisible();

  await page.goto(threadHref!);
  await expect(main(page)).toContainText(question);
});

test("a goal rolls up a linked task, survives deletion's detach, and restores honestly", async ({
  page,
}) => {
  const stamp = Date.now();
  const goalTitle = `Ship the thesis ${stamp}`;
  const taskTitle = `Draft chapter ${stamp}`;

  await page.goto("/goals");
  await page.fill('input[name="title"]', goalTitle);
  await main(page).getByRole("button", { name: /create goal/i }).click();
  await expect(main(page)).toContainText(goalTitle);

  // Link a task to it from the ordinary task form — the goal picker only
  // appears once at least one goal exists.
  await page.goto("/tasks");
  await page.fill('input[name="title"]', taskTitle);
  await page.selectOption('select[name="goalId"]', { label: goalTitle });
  await main(page).getByRole("button", { name: /add task/i }).click();
  await expect(main(page)).toContainText(taskTitle);

  await page.goto("/goals");
  await main(page).getByRole("link", { name: new RegExp(goalTitle) }).click();
  await page.waitForURL(/\/goals\/[0-9a-f-]{36}$/);

  const progress = main(page).getByRole("progressbar", { name: /goal progress/i });
  await expect(progress).toHaveAttribute("aria-valuenow", "0");
  await expect(main(page)).toContainText(taskTitle);

  // Completing the task from the goal's own page rolls up to 100% in place,
  // with no reload — the page is a server component, so this is also what
  // proves the action's revalidation reaches /goals/[id], not just /goals.
  await main(page)
    .getByRole("button", { name: new RegExp(`complete ${taskTitle}`, "i") })
    .click();
  await expect(progress).toHaveAttribute("aria-valuenow", "100");

  // Deleting goes through the app's native confirm(), which Playwright can
  // answer — the browser automation used for manual checks could not.
  page.once("dialog", (dialog) => dialog.accept());
  await main(page).getByRole("button", { name: /delete goal/i }).click();
  await page.waitForURL(/\/goals$/);
  expect(await mainText(page)).not.toContain(goalTitle.toLowerCase());

  // Deleting a goal detaches its work rather than taking it along.
  await page.goto("/tasks");
  await expect(main(page)).toContainText(taskTitle);

  await page.goto("/trash");
  await expect(main(page)).toContainText(goalTitle);
  await main(page)
    .getByRole("listitem")
    .filter({ hasText: goalTitle })
    .getByRole("button", { name: /restore/i })
    .click();
  await expect(main(page)).not.toContainText(goalTitle);

  // The goal was at 100% when deleted. Its task is no longer attached, so it
  // must come back at 0%, not at the figure it was holding.
  await page.goto("/goals");
  await expect(
    main(page).getByRole("progressbar", { name: `${goalTitle} progress` }),
  ).toHaveAttribute("aria-valuenow", "0");
});

test("navigation reaches every section", async ({ page }) => {
  for (const [path, heading] of [
    ["/goals", /goals/i],
    ["/search", /search/i],
    ["/cards", /cards/i],
    ["/review", /weekly review/i],
    ["/stats", /study stats/i],
    ["/courses", /courses/i],
    ["/references", /references/i],
    ["/settings", /settings/i],
    ["/trash", /trash/i],
    ["/calendar/subscriptions", /imported calendars/i],
    ["/plan", /plan my week/i],
  ] as const) {
    await page.goto(path);
    await expect(
      main(page).getByRole("heading", { level: 1 }),
      `heading on ${path}`,
    ).toHaveText(heading);
  }
});

/** Creates a note through the form and waits for its page. */
async function createNote(page: Page, title: string, content: string) {
  await page.goto("/notes/new");
  await page.fill('input[name="title"]', title);
  if (content) await page.fill('textarea[name="content"]', content);
  await main(page).getByRole("button", { name: /create note/i }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);
}

test("a note shows typeset maths and highlighted code, and a bad formula does not break the page", async ({
  page,
}) => {
  await createNote(
    page,
    `Maths ${Date.now()}`,
    [
      "Energy: $E = mc^2$",
      "",
      "$$",
      "\\frac{a}{b}",
      "$$",
      "",
      "Broken: $\\frac{1$",
      "",
      "```python",
      "def f():",
      "    return 1",
      "```",
      "",
      "It costs \\$5 and \\$10.",
    ].join("\n"),
  );

  await expect(main(page).locator(".katex").first()).toBeVisible();
  await expect(main(page).locator(".katex-display")).toHaveCount(1);
  // The broken formula shows as its typed text rather than failing the note.
  await expect(main(page).locator(".katex-error")).toHaveCount(1);
  await expect(main(page).locator(".hljs-keyword").first()).toBeVisible();
  await expect(main(page)).toContainText("$5 and $10");
});

test("a very wide formula scrolls inside its own box on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const terms = Array.from({ length: 80 }, (_, i) => `x_{${i}}`).join(" + ");
  await createNote(page, `Wide ${Date.now()}`, `$$\n${terms}\n$$`);

  await expect(main(page).locator(".katex-display")).toHaveCount(1);
  // A formula wider than the screen must scroll in its own box, never widen
  // the page (the redesign's phone overflow passed every other check).
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a note that is only a formula still renders", async ({ page }) => {
  await createNote(page, `Only maths ${Date.now()}`, "$x$");
  await expect(main(page).locator(".katex").first()).toBeVisible();
});

test("an empty note still shows the empty message", async ({ page }) => {
  await createNote(page, `Empty ${Date.now()}`, "");
  await expect(main(page)).toContainText("This note is empty");
});

/**
 * Puts text in the note box the way a paste does, in one input event. `fill` types it
 * through the browser's editing machinery, which for a hundred thousand characters
 * takes ten seconds or more on this machine and is not what these tests are about.
 */
async function pasteIntoNote(page: Page, text: string) {
  await page.locator('textarea[name="content"]').evaluate((box, value) => {
    const area = box as HTMLTextAreaElement;
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    set.call(area, value);
    area.dispatchEvent(new Event("input", { bubbles: true }));
  }, text);
}

test("a note under the limit as typed saves even though the browser sends it over", async ({ page }) => {
  // 50,002 characters, 50,000 of them line breaks. A browser sends each line break as CR LF,
  // so the server receives 100,002 characters; the limit, 100,000, is on what was typed.
  //
  // Blank lines on purpose. Saving a note indexes it before the page moves on, and CI embeds
  // every chunk with a real Ollama on a CPU runner: 98,000 characters of text (82 chunks) did
  // not finish inside this test's minute, and the backlog in Ollama made the next test's save
  // time out as well. Blank lines make one chunk, and the rule is the same. The unit tests hold
  // the exact boundary (100,000 kept, 100,001 refused).
  const title = `Many lines ${Date.now()}`;
  await page.goto("/notes/new");
  await page.fill('input[name="title"]', title);
  await pasteIntoNote(page, "x" + "\n".repeat(50_000) + "y");
  await main(page).getByRole("button", { name: /create note/i }).click();

  // An ordinary save takes a second or two; a refusal shows at once and would otherwise wait a minute.
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  await expect(main(page).getByRole("heading", { level: 1 })).toContainText(title);
});

test("a note over the limit stays on the form and says how long a note may be", async ({ page }) => {
  await page.goto("/notes/new");
  await page.fill('input[name="title"]', `Too long ${Date.now()}`);
  await pasteIntoNote(page, "x".repeat(100_001));
  await main(page).getByRole("button", { name: /create note/i }).click();

  await expect(main(page).getByRole("alert")).toContainText("100,000 characters");
  await expect(main(page).getByRole("alert")).toContainText("line break counts as one");
  expect(page.url()).toMatch(/\/notes\/new$/);
});

test("a note whose code nests absurdly deep falls back to plain text instead of breaking its page", async ({
  page,
}) => {
  // About 4,000 nested template-literal substitutions overflow the stack while
  // the page is rendered. No one writes this, but an imported file can hold it.
  // Put in the database, not saved through the form: saving waits for the model to index these 12,000 characters of symbols, which took
  // 14 to 34 seconds on CI and once over a minute, and this is about drawing the note.
  const id = randomUUID();
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO "Note" ("id","userId","title","content","updatedAt") SELECT $1, "id", $3, $4, now() FROM "User" WHERE "email" = $2`,
      [id, readFileSync("tests/e2e/.auth/email.txt", "utf8").trim(), `Deep ${Date.now()}`, "```typescript\n" + "`${".repeat(4000) + "\n```"],
    );
  } finally {
    await client.end();
  }
  await page.goto(`/notes/${id}`);
  await expect(main(page)).toContainText("could not be displayed as formatted text");
  // The way back to the editor must survive.
  await expect(main(page).getByRole("button", { name: /^edit$/i })).toBeVisible();
});

// The template picker on New note. The chips are buttons named after the template.
const chip = (page: Page, name: string) =>
  main(page).getByRole("button", { name, exact: true });
const replaceQuestion = (page: Page) =>
  main(page).getByText("Replace what you have written?");

test("a template fills the note and the created note shows its outline", async ({
  page,
}) => {
  await page.goto("/notes/new");
  await chip(page, "Cornell").click();

  await expect(chip(page, "Cornell")).toHaveAttribute("aria-pressed", "true");
  await expect(main(page).getByLabel("Note title")).toHaveValue(/^Cornell notes, /);
  await expect(main(page).getByLabel("Note content")).toHaveValue(/## Cues and questions/);
  await expect(main(page).getByLabel("Tags")).toHaveValue("cornell");

  await main(page).getByRole("button", { name: /create note/i }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);
  await expect(
    main(page).getByRole("heading", { name: "Cues and questions" }),
  ).toBeVisible();
});

test("an untouched switch asks nothing; typed text asks first, and Keep keeps while Replace replaces", async ({
  page,
}) => {
  await page.goto("/notes/new");
  const content = main(page).getByLabel("Note content");

  await chip(page, "Lecture").click();
  await chip(page, "Meeting").click();
  await expect(replaceQuestion(page)).toBeHidden();
  await expect(content).toHaveValue(/## Attendees/);

  await content.fill("my own words");
  await chip(page, "Paper summary").click();
  await expect(replaceQuestion(page)).toBeVisible();
  await expect(main(page)).toContainText("Choosing Paper summary swaps the text below");
  await expect(main(page).getByRole("button", { name: "Keep my text" })).toBeFocused();

  await main(page).getByRole("button", { name: "Keep my text" }).click();
  await expect(content).toHaveValue("my own words");
  await expect(chip(page, "Meeting")).toHaveAttribute("aria-pressed", "true");
  await expect(content).toBeFocused();

  await chip(page, "Paper summary").click();
  await main(page).getByRole("button", { name: "Replace text" }).click();
  await expect(content).toHaveValue(/## Reference/);
  await expect(replaceQuestion(page)).toBeHidden();
  await expect(chip(page, "Paper summary")).toHaveAttribute("aria-pressed", "true");
});

test("pressing another chip while the question is open updates it, and pressing the selected chip dismisses it", async ({
  page,
}) => {
  await page.goto("/notes/new");
  const content = main(page).getByLabel("Note content");
  await content.fill("x");

  await chip(page, "Lecture").click();
  await expect(main(page)).toContainText("Choosing Lecture swaps");
  await chip(page, "Meeting").click();
  await expect(main(page)).toContainText("Choosing Meeting swaps");
  await chip(page, "Blank").click();
  await expect(replaceQuestion(page)).toBeHidden();
  await expect(content).toHaveValue("x");
});

test("going back to Blank clears an untouched template", async ({ page }) => {
  await page.goto("/notes/new");
  await chip(page, "Lecture").click();
  await chip(page, "Blank").click();

  await expect(main(page).getByLabel("Note title")).toHaveValue("");
  await expect(main(page).getByLabel("Note content")).toHaveValue("");
  await expect(main(page).getByLabel("Tags")).toHaveValue("");
  await expect(replaceQuestion(page)).toBeHidden();
});

test("the link preselects a template, and a bad template id is Blank", async ({
  page,
}) => {
  await page.goto("/notes/new?template=meeting");
  await expect(chip(page, "Meeting")).toHaveAttribute("aria-pressed", "true");
  await expect(main(page).getByLabel("Note content")).toHaveValue(/## Attendees/);

  for (const query of [
    "template=nope",
    "template=lecture&template=cornell",
    "template=" + "a".repeat(5000),
  ]) {
    await page.goto(`/notes/new?${query}`);
    await expect(chip(page, "Blank")).toHaveAttribute("aria-pressed", "true");
    await expect(main(page).getByLabel("Note content")).toHaveValue("");
  }

  // A title preset from a not-yet-written wiki link beats the template's own.
  await page.goto("/notes/new?title=Ada&template=lecture");
  await expect(main(page).getByLabel("Note title")).toHaveValue("Ada");
  await expect(main(page).getByLabel("Note content")).toHaveValue(/## Key ideas/);
});

test("on a phone the templates do not widen the page and every chip is easy to tap", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/notes/new");

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  for (const name of ["Blank", "Lecture", "Cornell", "Paper summary", "Meeting"]) {
    const box = await chip(page, name).boundingBox();
    expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(44);
  }
});

test("editing an existing note shows no template picker", async ({ page }) => {
  await createNote(page, `Plain ${Date.now()}`, "x");
  await main(page).getByRole("button", { name: /^edit$/i }).click();

  await expect(main(page).getByLabel("Note title")).toBeVisible();
  await expect(main(page).getByText("Start from")).toBeHidden();
});

test("a title and tags the person typed survive choosing a template", async ({
  page,
}) => {
  await page.goto("/notes/new");
  await main(page).getByLabel("Note title").fill("Ada's seminar");
  await main(page).getByLabel("Tags").fill("ml, week3");
  await chip(page, "Lecture").click();

  // The text box was untouched, so there is no question and the outline is written...
  await expect(replaceQuestion(page)).toBeHidden();
  await expect(main(page).getByLabel("Note content")).toHaveValue(/## Key ideas/);
  // ...but the title and tags are the person's own and stay.
  await expect(main(page).getByLabel("Note title")).toHaveValue("Ada's seminar");
  await expect(main(page).getByLabel("Tags")).toHaveValue("ml, week3");
});

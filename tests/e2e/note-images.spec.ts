import { readFile, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { Client } from "pg";

/** Images pasted, dropped or picked into a note's text (ROADMAP item 81). */

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const main = (page: Page) => page.locator("main");
const content = (page: Page) => main(page).getByLabel("Note content");
const alert = (page: Page) => main(page).getByRole("alert");
const SHOWN = /!\[([^\]]+)\]\(\/api\/attachments\/[0-9a-f-]{36}\)/;
const made: string[] = [];

async function sql(statement: string, params: unknown[] = []) {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(statement, params)).rows;
  } finally {
    await client.end();
  }
}
const stored = (id: string) => sql(`SELECT "filename", "mimeType", "storageKey" FROM "Attachment" WHERE "noteId" = $1`, [id]);

test.afterEach(async () => {
  for (const id of made.splice(0)) {
    for (const row of await stored(id)) await unlink(`data/attachments/${row.storageKey}`).catch(() => {});
    await sql(`DELETE FROM "Note" WHERE "id" = $1`, [id]);
  }
});

/** A note of the test account, open in the editor. */
async function editing(page: Page, text: string) {
  const id = randomUUID();
  made.push(id);
  const email = await readFile("tests/e2e/.auth/email.txt", "utf8");
  await sql(`INSERT INTO "Note" ("id", "userId", "title", "content", "updatedAt") SELECT $1, "id", 'Images host', $2, now() FROM "User" WHERE "email" = $3`, [id, text, email]);
  await page.goto(`/notes/${id}`);
  await expect(async () => {
    await main(page).getByRole("button", { name: "Edit", exact: true }).click({ timeout: 1000 });
    await expect(content(page)).toBeVisible({ timeout: 1000 });
  }).toPass();
  return id;
}

type Given = { name: string; type: string; base64: string };
/** What the browser fires for a paste or a drop, with real files in it. */
async function give(page: Page, kind: "paste" | "drop", files: Given[], text = "") {
  return content(page).evaluate(
    (box, given) => {
      const data = new DataTransfer();
      for (const f of given.files) data.items.add(new File([Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
      if (given.text) data.setData("text/plain", given.text);
      const init = { bubbles: true, cancelable: true };
      return !box.dispatchEvent(given.kind === "paste" ? new ClipboardEvent("paste", { ...init, clipboardData: data }) : new DragEvent("drop", { ...init, dataTransfer: data }));
    },
    { kind, files, text },
  );
}
const png = (name = "image.png"): Given => ({ name, type: "image/png", base64: PNG });

test("a pasted image goes in at the caret, is saved with the note and is shown", async ({ page }) => {
  const id = await editing(page, "before after");
  await content(page).evaluate((box: HTMLTextAreaElement) => {
    box.focus();
    box.setSelectionRange(7, 7);
  });
  expect(await give(page, "paste", [png()])).toBe(true);
  await expect(content(page)).toHaveValue(/^before !\[Image\]\(\/api\/attachments\/[0-9a-f-]{36}\)after$/);
  await page.keyboard.type(" ");
  await expect(content(page)).toHaveValue(/\) after$/);
  await main(page).getByRole("button", { name: "Save changes" }).click();
  await expect(main(page).getByText("Saved and re-indexed.")).toBeVisible();
  await main(page).getByRole("button", { name: "Done" }).click();
  const image = main(page).locator("[data-note-body] img");
  await expect(image).toHaveAttribute("alt", "Image");
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  expect(await stored(id)).toHaveLength(1);

  await main(page).getByRole("tab", { name: /Files/ }).click();
  let asked = "";
  page.once("dialog", (dialog) => {
    asked = dialog.message();
    void dialog.dismiss();
  });
  await main(page).getByRole("button", { name: "Remove", exact: true }).click();
  expect(asked).toContain("shown in the note's text");
});

test("two dropped images both go in, and what is typed meanwhile stays", async ({ page }) => {
  const id = await editing(page, "start");
  await content(page).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.route(`**/notes/${id}`, async (route) => {
    if (route.request().method() === "POST") await new Promise((done) => setTimeout(done, 700));
    await route.continue();
  });
  expect(await give(page, "drop", [png("Cell one.png"), png("Cell two.png")])).toBe(true);
  await expect(main(page).getByText("Adding 2 images…")).toBeVisible();
  await page.keyboard.type(" typed");
  await expect(content(page)).toHaveValue(/^start!\[Cell one\]\([^)]+\)\n\n!\[Cell two\]\([^)]+\) typed$/);
  await page.keyboard.type("!");
  await expect(content(page)).toHaveValue(/ typed!$/);
});

test("the button picks an image, which goes at the end of a note nobody clicked into", async ({ page }) => {
  await editing(page, "words");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), main(page).getByRole("button", { name: "Add image" }).click()]);
  await chooser.setFiles({ name: "Lab [1].png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") });
  await expect(content(page)).toHaveValue(/^words!\[Lab 1\]/);
});

test("text copied with a picture of itself is left to the browser", async ({ page }) => {
  const id = await editing(page, "x");
  expect(await give(page, "paste", [png()], "a\tb")).toBe(false);
  expect(await stored(id)).toHaveLength(0);
});

test("a PDF, and a page that calls itself a PNG, are refused with the reason and nothing is stored", async ({ page }) => {
  const id = await editing(page, "x");
  expect(await give(page, "drop", [{ name: "a.pdf", type: "application/pdf", base64: btoa("%PDF-1.7") }])).toBe(true);
  await expect(alert(page)).toContainText("Only PNG, JPEG, GIF and WebP");
  await give(page, "paste", [{ name: "a.png", type: "image/png", base64: btoa("<html><script>1</script>") }]);
  await expect(alert(page)).toContainText("not an image");
  await expect(content(page)).toHaveValue("x");
  expect(await stored(id)).toHaveLength(0);
});

test("a failed upload says so and the text is untouched", async ({ page }) => {
  const id = await editing(page, "x");
  await page.route(`**/notes/${id}`, (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await give(page, "paste", [png()]);
  await expect(alert(page)).toContainText("could not be added");
  await expect(content(page)).toHaveValue("x");
});

test("a note that is not created yet asks for that first", async ({ page }) => {
  await page.goto("/notes/new");
  await expect(async () => {
    await main(page).getByRole("button", { name: "Add image" }).click();
    await expect(alert(page)).toContainText("Create the note first", { timeout: 500 });
  }).toPass();
  await expect(content(page)).not.toHaveValue(SHOWN);
});

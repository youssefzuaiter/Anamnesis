import { readFile, unlink } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { Client } from "pg";
import { openNoteMore, openNoteTab } from "./note-page";

/** The words in photos and scans (ROADMAP item 87). A stand-in answers at the address `playwright.config.ts` gives the app. */

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const main = (page: Page) => page.locator("main");
let reader: Server;
let answer: { status: number; pages: string[]; wait?: number };
const notes: string[] = [];

async function sql(statement: string, params: unknown[] = []) {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(statement, params)).rows;
  } finally {
    await client.end();
  }
}

test.beforeAll(async () => {
  reader = createServer((req, res) => {
    req.resume().on("end", () => {
      const { status, pages, wait = 0 } = answer;
      setTimeout(() => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ pages, total: pages.length })), wait);
    });
  });
  await new Promise<void>((done) => reader.listen(3178, "127.0.0.1", done));
});
test.afterAll(() => {
  reader.close();
  reader.closeAllConnections();
});
test.afterEach(async () => {
  for (const id of notes.splice(0)) {
    for (const row of await sql(`SELECT "storageKey" FROM "Attachment" WHERE "noteId" = $1`, [id])) await unlink(`data/attachments/${row.storageKey}`).catch(() => {});
    await sql(`DELETE FROM "WorkspaceEmbedding" WHERE "sourceId" = $1`, [id]);
    await sql(`DELETE FROM "Note" WHERE "id" = $1`, [id]);
  }
});

const words = async (id: string) => (await sql(`SELECT "readText" FROM "Attachment" WHERE "noteId" = $1`, [id]))[0]?.readText;

/** A note of the test account with its Files tab open and one photo just added. */
async function withPhoto(page: Page) {
  const id = randomUUID();
  notes.push(id);
  const email = await readFile("tests/e2e/.auth/email.txt", "utf8");
  await sql(`INSERT INTO "Note" ("id", "userId", "title", "content", "updatedAt") SELECT $1, "id", 'Photo host', 'Text.', now() FROM "User" WHERE "email" = $2`, [id, email]);
  await page.goto(`/notes/${id}`);
  await openNoteTab(page, "Files");
  await main(page).getByLabel("File to attach").setInputFiles({ name: "whiteboard.png", mimeType: "image/png", buffer: PNG });
  await main(page).getByRole("button", { name: "Attach", exact: true }).click();
  await expect(main(page).getByRole("link", { name: "whiteboard.png" })).toBeVisible();
  return id;
}

test("a photo's words appear by themselves, and a correction is kept", async ({ page }) => {
  answer = { status: 200, pages: ["Vize: 12 Kasim"], wait: 1500 };
  const id = await withPhoto(page);
  await expect(main(page).getByText("Reading the text…")).toBeVisible();
  await main(page).getByText("Text in this photo").click();
  const box = main(page).getByLabel("Words in whiteboard.png");
  await expect(box).toHaveValue("Vize: 12 Kasim");
  await expect(main(page).getByRole("button", { name: "Keep correction" })).toHaveCount(0);
  await box.fill("Vize: 12 Kasım");
  await main(page).getByRole("button", { name: "Keep correction" }).click();
  await expect.poll(() => words(id)).toBe("Vize: 12 Kasım");
  await page.reload();
  await openNoteTab(page, "Files");
  await main(page).getByText("Text in this photo").click();
  await expect(main(page).getByLabel("Words in whiteboard.png")).toHaveValue("Vize: 12 Kasım");
});

test("with the reader off the photo is stored, says so, and can be read later", async ({ page }) => {
  answer = { status: 503, pages: [] };
  const id = await withPhoto(page);
  await expect(main(page).getByText("could not be read")).toBeVisible();
  await main(page).getByRole("button", { name: "Read it again" }).click();
  await expect(main(page).getByRole("alert")).toContainText("not running");
  answer = { status: 200, pages: ["Now it works"] };
  await main(page).getByRole("button", { name: "Read it again" }).click();
  await expect(main(page).getByText("Text in this photo")).toBeVisible();
  expect(await words(id)).toBe("Now it works");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`the words fit a phone (${colorScheme})`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ colorScheme });
    answer = { status: 200, pages: [`${"unbroken".repeat(40)}\nVize: 12 Kasım`] };
    await withPhoto(page);
    await main(page).getByText("Text in this photo").click();
    await expect(main(page).getByLabel("Words in whiteboard.png")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

/** Two blank pages: what a scan is to a reader of text. */
function blankPdf(): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>",
    ...[0, 1].map(() => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] >>"),
  ];
  let out = "%PDF-1.4\n";
  const at = objects.map((object, i) => {
    const start = out.length;
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return start;
  });
  const xref = out.length;
  out += `xref\n0 5\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out);
}

test("a scanned PDF becomes a note with its pages, and one without words is refused", async ({ page }) => {
  await page.goto("/notes/import");
  const give = async () => {
    await page.getByLabel("PDF file").setInputFiles({ name: "Old handout.pdf", mimeType: "application/pdf", buffer: blankPdf() });
    await page.getByRole("button", { name: "Import PDF" }).click();
  };
  answer = { status: 200, pages: ["", ""] };
  await give();
  await expect(main(page).getByRole("alert")).toContainText("No words were found");
  answer = { status: 200, pages: ["Page one of the handout", "Page two of the handout"] };
  await give();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);
  notes.push(page.url().split("/").pop()!);
  await expect(main(page)).toContainText("Page two of the handout");
  await openNoteMore(page);
  await expect(main(page).getByRole("link", { name: "Ask about this paper" })).toBeVisible();
});

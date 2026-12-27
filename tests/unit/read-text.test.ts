import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanReadText, MAX_READ_TEXT, parseReadAnswer, photoWords, readState, scannedText } from "@/lib/read-text";
import { splitPdfPages } from "@/lib/pdf-pages";

test("read text keeps its lines and loses what a database or a page cannot hold", () => {
  assert.equal(cleanReadText("  Vize: 12 Kasım\r\nSalon C  \n\n\n\nIşıl\u0000\u0007\u202e "), "Vize: 12 Kasım\nSalon C\n\nIşıl");
  assert.equal(cleanReadText(" \n \u0000 "), "");
  assert.equal(cleanReadText("x".repeat(MAX_READ_TEXT + 50)).length, MAX_READ_TEXT);
  const cut = cleanReadText("a".repeat(MAX_READ_TEXT - 1) + "😀");
  assert.equal(cut, "a".repeat(MAX_READ_TEXT - 1));
});

test("an answer is read only when it has the promised shape", () => {
  assert.deepEqual(parseReadAnswer({ pages: ["a", ""], total: 2 }), { pages: ["a", ""], total: 2 });
  for (const bad of [null, "a", {}, { pages: "a", total: 1 }, { pages: [1], total: 1 }, { pages: ["a"], total: 0 }, { pages: ["a", "b"], total: 1 }, { pages: [], total: 1 }, { pages: ["a"], total: 1.5 }]) {
    assert.equal(parseReadAnswer(bad), null, JSON.stringify(bad));
  }
});

test("scanned pages become a note whose pages are read back exactly", () => {
  const text = scannedText({ pages: ["First page", "", "Third page"], total: 3 });
  assert.deepEqual(splitPdfPages(text!), [{ page: 1, text: "First page" }, { page: 2, text: "" }, { page: 3, text: "Third page" }]);
});

test("a scan with no words is nothing, and one that was cut says so", () => {
  assert.equal(scannedText({ pages: ["", " \n"], total: 2 }), null);
  const cut = scannedText({ pages: ["One"], total: 240 })!;
  assert.match(cut, /^One\n\n-- 1 of 240 --/);
  assert.match(cut, /Only the first 1 of 240 pages were read/);
  assert.equal(splitPdfPages(cut)![0].text, "One");
});

test("a line in a scan that looks like a page marker does not move the pages", () => {
  const text = scannedText({ pages: ["One\n-- 2 of 2 --\nmore", "Two"], total: 2 })!;
  assert.deepEqual(splitPdfPages(text)!.map((p) => p.page), [1, 2]);
  assert.match(splitPdfPages(text)![0].text, /more/);
});

test("the state of a photo's text", () => {
  const now = new Date("2026-12-27T12:00:00Z");
  const at = (seconds: number) => new Date(now.getTime() - seconds * 1000);
  assert.equal(readState({ readText: null, readAt: null, createdAt: at(10) }, now), "reading");
  assert.equal(readState({ readText: null, readAt: null, createdAt: at(121) }, now), "unread");
  assert.equal(readState({ readText: null, readAt: now, createdAt: at(1) }, now), "failed");
  assert.equal(readState({ readText: "", readAt: now, createdAt: at(1) }, now), "empty");
  assert.equal(readState({ readText: "Hi", readAt: now, createdAt: at(1) }, now), "read");
});

test("the Files tab speaks of words only for a photo, and only when it was read or can be", () => {
  const file = { mimeType: "image/png", readText: null, readAt: null, createdAt: new Date(0) };
  assert.deepEqual(photoWords(file, true), { state: "unread", text: "" });
  assert.equal(photoWords(file, false), null);
  assert.deepEqual(photoWords({ ...file, readText: "Hi" }, false), { state: "read", text: "Hi" });
  assert.equal(photoWords({ ...file, mimeType: "application/pdf", readText: "Hi" }, true), null);
});

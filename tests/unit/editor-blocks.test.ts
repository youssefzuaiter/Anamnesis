import { test } from "node:test";
import assert from "node:assert/strict";
import { BLOCKS, filterBlocks, insertBlock, slashTrigger, type Block } from "@/lib/editor-blocks";

const block = (id: string): Block => BLOCKS.find((b) => b.id === id)!;

test("a slash at the start of a line, with letters after it, opens the menu", () => {
  assert.deepEqual(slashTrigger("/", 1), { from: 0, query: "" });
  assert.deepEqual(slashTrigger("hello\n/cal", 10), { from: 6, query: "cal" });
  assert.deepEqual(slashTrigger("/two words", 10), { from: 0, query: "two words" });
});

test("a slash anywhere else does not", () => {
  assert.equal(slashTrigger("a /b", 4), null);
  assert.equal(slashTrigger("see http://x", 12), null);
  assert.equal(slashTrigger(" /b", 3), null);
  assert.equal(slashTrigger("/usr/bin", 8), null);
  assert.equal(slashTrigger("/a.b", 4), null);
  assert.equal(slashTrigger("/" + "a".repeat(25), 26), null);
  assert.equal(slashTrigger("text", 4), null);
});

test("only the text before the caret counts", () => {
  assert.deepEqual(slashTrigger("/cal and more", 4), { from: 0, query: "cal" });
  assert.equal(slashTrigger("/cal\nnext", 9), null);
});

test("no menu inside a fenced code block", () => {
  assert.equal(slashTrigger("```\n/", 5), null);
  assert.deepEqual(slashTrigger("```\ncode\n```\n/", 14), { from: 13, query: "" });
});

test("filtering matches the name and the hint, any case, and keeps the order", () => {
  assert.equal(filterBlocks("").length, BLOCKS.length);
  assert.deepEqual(filterBlocks("CALL").map((b) => b.id).slice(0, 4), ["callout-note", "callout-tip", "callout-warning", "callout-danger"]);
  assert.ok(filterBlocks("fold").some((b) => b.id === "toggle"));
  assert.equal(filterBlocks("zzzz").length, 0);
  assert.ok(filterBlocks("  table ").some((b) => b.id === "table"));
});

test("every block has a unique id, a name, a hint and text a reader can use", () => {
  assert.equal(new Set(BLOCKS.map((b) => b.id)).size, BLOCKS.length);
  for (const b of BLOCKS) {
    assert.ok(b.label.length > 0 && b.hint.length > 0 && b.glyph.length > 0, b.id);
    if (b.id !== "table") assert.ok(b.markdown.length > 0, b.id);
  }
});

test("a block replaces the typed slash text and selects its placeholder", () => {
  const text = "Intro\n\n/cal";
  const r = insertBlock(text, 7, 11, block("callout-note"));
  assert.equal(r.text, "Intro\n\n> [!note] Note\n> Write the aside here.\n");
  assert.equal(r.text.slice(r.selectStart, r.selectEnd), "Write the aside here.");
});

test("a block starting mid-line goes on its own line after a blank one", () => {
  const r = insertBlock("some words", 10, 10, block("heading-2"));
  assert.equal(r.text, "some words\n\n## Heading\n");
  assert.equal(r.text.slice(r.selectStart, r.selectEnd), "Heading");
});

test("text after the caret is kept and separated from the block", () => {
  const r = insertBlock("/x\nnext line", 0, 2, block("divider"));
  assert.ok(r.text.startsWith("---\n"));
  assert.ok(r.text.endsWith("next line"));
  assert.ok(r.text.includes("---\n\nnext line") || r.text.includes("---\nnext line"));
});

test("a callout right before text is still a separate block", () => {
  const r = insertBlock("/c\nafter", 0, 2, block("callout-tip"));
  const lines = r.text.split("\n");
  assert.equal(lines[0], "> [!tip] Tip");
  assert.equal(lines[1], "> Write the tip here.");
  assert.equal(lines[2], "");
  assert.equal(lines[3], "after");
});

test("the toggle writes a closed callout and the code block selects its body", () => {
  assert.ok(insertBlock("", 0, 0, block("toggle")).text.startsWith("> [!note]- "));
  const code = insertBlock("", 0, 0, block("code"));
  assert.equal(code.text.slice(code.selectStart, code.selectEnd), "code");
});

test("a selected piece of text is replaced, and the rest of the note is untouched", () => {
  const text = "AAA\n\nreplace me\n\nZZZ";
  const from = text.indexOf("replace");
  const r = insertBlock(text, from, from + 10, block("quote"));
  assert.ok(r.text.startsWith("AAA\n\n> "));
  assert.ok(r.text.endsWith("ZZZ"));
  assert.ok(!r.text.includes("replace me"));
});

test("insertion at the very start and the very end of a note", () => {
  assert.equal(insertBlock("", 0, 0, block("bullets")).text, "- List item\n");
  const end = insertBlock("last", 4, 4, block("tasks"));
  assert.ok(end.text.startsWith("last\n\n- [ ] "));
});

test("a table block as plain text is a starter table the editor can open", () => {
  const r = insertBlock("", 0, 0, { ...block("table"), markdown: "| a | b |\n| - | - |\n|  |  |" });
  assert.ok(r.text.startsWith("| a | b |"));
});

test("a match in the name comes before a match only in the hint", () => {
  const ids = filterBlocks("c").map((b) => b.id);
  const firstHintOnly = filterBlocks("c").findIndex((b) => !b.label.toLowerCase().includes("c"));
  assert.ok(firstHintOnly > 0);
  for (const b of filterBlocks("c").slice(0, firstHintOnly)) assert.ok(b.label.toLowerCase().includes("c"), b.id);
  for (const b of filterBlocks("c").slice(firstHintOnly)) assert.ok(!b.label.toLowerCase().includes("c"), b.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids[0], "callout-note");
});

test("the Embed block writes an embed line and selects the title to replace", () => {
  assert.equal(filterBlocks("embed")[0].id, "embed");
  const block = BLOCKS.find((b) => b.id === "embed");
  assert.ok(block);
  const result = insertBlock("", 0, 0, block);
  assert.equal(result.text, "![[Note title]]\n");
  assert.equal(result.text.slice(result.selectStart, result.selectEnd), "Note title");
});

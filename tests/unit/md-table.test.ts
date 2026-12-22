import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_TABLE_COLS,
  MAX_TABLE_ROWS,
  findTableAt,
  newTable,
  parseTable,
  serializeTable,
  type MdTable,
} from "@/lib/md-table";

const sample = "| Model | Layers | Score |\n| --- | --- | --- |\n| Base | 6 | 27.3 |\n| Big | 6 | 28.4 |";

test("parses a table into a header, alignments and rows", () => {
  const t = parseTable(sample)!;
  assert.deepEqual(t.rows[0], ["Model", "Layers", "Score"]);
  assert.deepEqual(t.rows[2], ["Big", "6", "28.4"]);
  assert.equal(t.rows.length, 3);
  assert.deepEqual(t.aligns, [null, null, null]);
});

test("writes a table back the way it was read, and is stable on a second round", () => {
  const t = parseTable(sample)!;
  const once = serializeTable(t);
  assert.equal(once, sample);
  assert.equal(serializeTable(parseTable(once)!), once);
});

test("keeps column alignment", () => {
  const t = parseTable("| a | b | c |\n| :-- | :-: | --: |\n| 1 | 2 | 3 |")!;
  assert.deepEqual(t.aligns, ["left", "center", "right"]);
  assert.equal(serializeTable(t), "| a | b | c |\n| :-- | :-: | --: |\n| 1 | 2 | 3 |");
});

test("a pipe typed in a cell is written escaped and read back as one pipe", () => {
  const t: MdTable = { aligns: [null, null], rows: [["a|b", "c"], ["d", "e\\f"]] };
  const text = serializeTable(t);
  assert.ok(text.includes("a\\|b"));
  assert.deepEqual(parseTable(text)!.rows, t.rows);
});

test("a line break inside a cell becomes a space, so a row stays one line", () => {
  const t: MdTable = { aligns: [null], rows: [["h"], ["one\ntwo\r\nthree"]] };
  assert.equal(serializeTable(t).split("\n").length, 3);
  assert.ok(serializeTable(t).includes("one two three"));
});

test("an empty cell is kept and the row keeps its width", () => {
  const t = parseTable("| a | b |\n| - | - |\n|  | x |")!;
  assert.deepEqual(t.rows[1], ["", "x"]);
  assert.equal(serializeTable(t).split("\n")[2], "|  | x |");
});

test("a table without outer pipes is read", () => {
  const t = parseTable("a | b\n--|--\n1 | 2")!;
  assert.deepEqual(t.rows, [["a", "b"], ["1", "2"]]);
});

test("short rows are padded and long rows cut to the header width", () => {
  const t = parseTable("| a | b |\n| - | - |\n| 1 |\n| 1 | 2 | 3 |")!;
  assert.deepEqual(t.rows, [["a", "b"], ["1", ""], ["1", "2"]]);
});

test("text that is not a table is refused", () => {
  assert.equal(parseTable("just text"), null);
  assert.equal(parseTable("| a | b |\n| x | y |"), null);
  assert.equal(parseTable("| a | b |\n| --- |"), null);
  assert.equal(parseTable(""), null);
});

test("a table over the size limit is refused rather than cut", () => {
  const wide = "|" + " a |".repeat(MAX_TABLE_COLS + 1) + "\n|" + " - |".repeat(MAX_TABLE_COLS + 1);
  assert.equal(parseTable(wide), null);
  const tall = ["| a |", "| - |", ...Array.from({ length: MAX_TABLE_ROWS }, () => "| x |")].join("\n");
  assert.equal(parseTable(tall), null);
});

test("newTable makes a header row and blank rows of the right size", () => {
  const t = newTable(3, 2);
  assert.equal(t.rows.length, 3);
  assert.equal(t.rows[0].length, 2);
  assert.deepEqual(t.aligns, [null, null]);
  assert.ok(parseTable(serializeTable(t)));
});

test("finds the table around the caret and where it starts and ends", () => {
  const text = `Intro\n\n${sample}\n\nAfter`;
  const start = text.indexOf("| Model");
  const end = start + sample.length;
  for (const caret of [start, start + 5, text.indexOf("Big"), end]) {
    const found = findTableAt(text, caret)!;
    assert.ok(found, `caret ${caret}`);
    assert.equal(found.from, start);
    assert.equal(found.to, end);
    assert.equal(text.slice(found.from, found.to), sample);
  }
  assert.equal(findTableAt(text, 2), null);
  assert.equal(findTableAt(text, text.length), null);
});

test("a caret in a table inside a code fence is not in a table", () => {
  const text = "```\n" + sample + "\n```";
  assert.equal(findTableAt(text, text.indexOf("Big")), null);
});

test("two tables apart are found separately", () => {
  const text = `${sample}\n\nbetween\n\n${sample}`;
  const second = findTableAt(text, text.lastIndexOf("Big"))!;
  assert.equal(second.from, text.lastIndexOf("| Model"));
});

test("hostile input is linear", () => {
  const start = Date.now();
  parseTable("|".repeat(100_000));
  parseTable("| a ".repeat(30_000) + "\n" + "|-".repeat(30_000));
  findTableAt("|\n".repeat(50_000), 25_000);
  findTableAt("a|b\n".repeat(50_000), 100_000);
  assert.ok(Date.now() - start < 1500, `took ${Date.now() - start} ms`);
});

test("a line of dashes under one cell is a rule or a heading, not a table", () => {
  assert.equal(parseTable("| a |\n---"), null);
  assert.equal(parseTable("a\n---\nb"), null);
  assert.equal(findTableAt("| a |\n---", 2), null);
});

test("a table at the editor's own row limit reads back, one row over does not", () => {
  const atLimit = newTable(MAX_TABLE_ROWS, 2);
  assert.equal(atLimit.rows.length, MAX_TABLE_ROWS);
  assert.deepEqual(parseTable(serializeTable(atLimit)), atLimit);
  assert.equal(parseTable(serializeTable(newTable(MAX_TABLE_ROWS + 1, 2))), null);
});

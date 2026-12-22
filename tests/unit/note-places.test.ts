import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMBED_MAX_CHARS,
  MAX_EMBEDS,
  blockAnchor,
  findPlace,
  headingAnchor,
  parseEmbedTargets,
  splitTarget,
  stripBlockMarker,
  truncateEmbed,
} from "@/lib/note-places";

test("splitTarget separates a title from a heading or a block id", () => {
  assert.deepEqual(splitTarget("Notes"), { title: "Notes", place: null });
  assert.deepEqual(splitTarget("Notes#Plan"), { title: "Notes", place: { kind: "heading", text: "Plan" } });
  assert.deepEqual(splitTarget(" Notes # Plan  "), { title: "Notes", place: { kind: "heading", text: "Plan" } });
  assert.deepEqual(splitTarget("Notes#^intro-1"), { title: "Notes", place: { kind: "block", id: "intro-1" } });
  // Only the first # splits; the rest belongs to the heading.
  assert.deepEqual(splitTarget("Notes#C# basics"), { title: "Notes", place: { kind: "heading", text: "C# basics" } });
  // Nothing after the # is no place; a note with nothing before it is the empty title.
  assert.deepEqual(splitTarget("Notes#"), { title: "Notes", place: null });
  assert.deepEqual(splitTarget("#Plan"), { title: "", place: { kind: "heading", text: "Plan" } });
  // A block id is letters, digits and hyphens, 1 to 40; anything else is just heading text.
  assert.deepEqual(splitTarget("Notes#^a b"), { title: "Notes", place: { kind: "heading", text: "^a b" } });
  assert.deepEqual(splitTarget(`Notes#^${"a".repeat(41)}`).place?.kind, "heading");
  assert.deepEqual(splitTarget(`Notes#^${"a".repeat(40)}`).place?.kind, "block");
});

test("parseEmbedTargets takes only a ![[...]] alone on its line, outside code, distinct, capped", () => {
  const text = [
    "intro",
    "![[One]]",
    "  ![[Two#Plan]]  ",
    "text ![[Inline]] more",
    "[[Link]]",
    "![[one]]", // the same note again, any case
    "> ![[Quoted]]",
    "- ![[Listed]]",
    "    ![[Indented code]]", // four spaces is a code block, not an embed
    "```",
    "![[In a fence]]",
    "```",
    "![[Three#^id1]]",
  ].join("\n");
  assert.deepEqual(parseEmbedTargets(text), ["One", "Two#Plan", "Three#^id1"]);

  const many = Array.from({ length: MAX_EMBEDS + 5 }, (_, i) => `![[Note ${i}]]`).join("\n");
  assert.equal(parseEmbedTargets(many).length, MAX_EMBEDS);
  assert.deepEqual(parseEmbedTargets(""), []);
});

const NOTE = [
  "# Course",
  "",
  "Opening paragraph about the course. ^intro",
  "",
  "## Plan",
  "Week one: read.",
  "",
  "### Week two",
  "Write.",
  "",
  "## Exams",
  "Final in December.",
  "",
  "- first point",
  "- second point ^points",
  "",
  "A quote that spans",
  "two lines ^spans",
  "",
  "| a | b |",
  "| - | - |",
  "| 1 | 2 |",
  "^table",
  "",
  "```",
  "## Not a heading",
  "",
  "text ^notablock",
  "```",
].join("\n");

test("findPlace returns a heading with everything under it, down to the next heading of the same or higher level", () => {
  assert.equal(findPlace(NOTE, { kind: "heading", text: "plan" }), "## Plan\nWeek one: read.\n\n### Week two\nWrite.");
  assert.equal(findPlace(NOTE, { kind: "heading", text: "  Week   two " }), "### Week two\nWrite.");
  assert.equal((findPlace(NOTE, { kind: "heading", text: "Exams" }) as string).startsWith("## Exams\nFinal in December."), true);
  assert.equal(findPlace(NOTE, { kind: "heading", text: "Missing" }), null);
});

test("a heading inside a code fence is not a heading", () => {
  assert.equal(findPlace(NOTE, { kind: "heading", text: "Not a heading" }), null);
  const section = findPlace(NOTE, { kind: "heading", text: "Exams" }) as string;
  assert.ok(section.includes("```"), "the fence below belongs to Exams");
});

test("findPlace returns a block by its id, with the marker removed", () => {
  assert.equal(findPlace(NOTE, { kind: "block", id: "intro" }), "Opening paragraph about the course.");
  assert.equal(findPlace(NOTE, { kind: "block", id: "spans" }), "A quote that spans\ntwo lines");
  // A marker on the last item of a list names the whole block (the list), as Obsidian does for the paragraph.
  assert.equal(findPlace(NOTE, { kind: "block", id: "points" }), "- first point\n- second point");
  // A marker alone on a line names the block above it.
  assert.equal(findPlace(NOTE, { kind: "block", id: "table" }), "| a | b |\n| - | - |\n| 1 | 2 |");
  assert.equal(findPlace(NOTE, { kind: "block", id: "nope" }), null);
  // Not inside a code fence.
  assert.equal(findPlace(NOTE, { kind: "block", id: "notablock" }), null);
});

test("a marker alone in its own paragraph names the paragraph above it", () => {
  assert.equal(findPlace("- a\n- b\n\n^list\n\nnext", { kind: "block", id: "list" }), "- a\n- b");
  // With nothing above it there is nothing to name.
  assert.equal(findPlace("^first\n\ntext", { kind: "block", id: "first" }), null);
});

test("the first block carrying an id wins", () => {
  assert.equal(findPlace("one ^x\n\ntwo ^x", { kind: "block", id: "x" }), "one");
});

test("a caret that is not at the end of a block, or not after a space, is not a marker", () => {
  assert.equal(findPlace("a^b\n\nc", { kind: "block", id: "b" }), null);
  assert.equal(findPlace("a ^b c", { kind: "block", id: "b" }), null);
  assert.equal(findPlace("x ^b   ", { kind: "block", id: "b" }), "x");
});

test("stripBlockMarker removes a trailing ^id and reports it", () => {
  assert.deepEqual(stripBlockMarker("Some text ^abc"), { text: "Some text", id: "abc" });
  assert.deepEqual(stripBlockMarker("Some text"), { text: "Some text", id: null });
  assert.deepEqual(stripBlockMarker("^abc"), { text: "", id: "abc" });
  assert.deepEqual(stripBlockMarker("2^10"), { text: "2^10", id: null });
});

test("an id needs a letter, so a power or a number is never hidden as a marker", () => {
  assert.deepEqual(stripBlockMarker("x ^2"), { text: "x ^2", id: null });
  assert.deepEqual(stripBlockMarker("see ^12-34"), { text: "see ^12-34", id: null });
  assert.deepEqual(stripBlockMarker("see ^1a"), { text: "see", id: "1a" });
  assert.equal(splitTarget("Notes#^2").place?.kind, "heading");
  assert.equal(findPlace("x ^2", { kind: "block", id: "2" }), null);
});

test("anchors are stable and safe", () => {
  assert.equal(blockAnchor("intro-1"), "b-intro-1");
  assert.equal(headingAnchor("Week two"), "h-week-two");
  assert.equal(headingAnchor("  C# & more!  "), "h-c-more");
  assert.equal(headingAnchor("Çalışma Planı"), "h-çalışma-planı");
  assert.equal(headingAnchor("!!!"), "h");
});

test("truncateEmbed keeps short text, and cuts long text at a line", () => {
  assert.deepEqual(truncateEmbed("short"), { text: "short", truncated: false });
  const long = Array.from({ length: 2000 }, (_, i) => `line ${i}`).join("\n");
  const cut = truncateEmbed(long);
  assert.equal(cut.truncated, true);
  assert.ok(cut.text.length <= EMBED_MAX_CHARS);
  assert.ok(long.startsWith(cut.text));
  assert.ok(long[cut.text.length] === "\n", "cut on a line boundary");
  // A single enormous line is cut hard.
  const one = truncateEmbed("x".repeat(EMBED_MAX_CHARS * 3));
  assert.equal(one.text.length, EMBED_MAX_CHARS);
  assert.equal(one.truncated, true);
});

test("hostile input stays fast", () => {
  const started = Date.now();
  const big = 100_000;
  for (const text of [
    " ^a".repeat(big / 3),
    "![[".repeat(big / 3),
    "#".repeat(big),
    "# a\n".repeat(big / 4),
    ("x ^" + "a".repeat(39) + "\n\n").repeat(big / 45),
    "\n".repeat(big),
  ]) {
    parseEmbedTargets(text);
    findPlace(text, { kind: "block", id: "zzz" });
    findPlace(text, { kind: "heading", text: "zzz" });
  }
  assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`);
});

test("a blank line inside a code fence does not split a block", () => {
  const text = "para\n```\ncode\n\nmore\n```\n^fenced";
  assert.equal(findPlace(text, { kind: "block", id: "fenced" }), "para\n```\ncode\n\nmore\n```");
});

test("text exactly at the limit is shown whole", () => {
  assert.deepEqual(truncateEmbed("x".repeat(EMBED_MAX_CHARS)), { text: "x".repeat(EMBED_MAX_CHARS), truncated: false });
  assert.equal(truncateEmbed("x".repeat(EMBED_MAX_CHARS + 1)).truncated, true);
});

test("a heading that also carries a block id is found by its words", () => {
  const note = "# Top\n\n## Why it matters ^why\nParallel training.\n\n## Next\nmore\n";
  assert.equal(findPlace(note, { kind: "heading", text: "Why it matters" }), "## Why it matters ^why\nParallel training.");
});

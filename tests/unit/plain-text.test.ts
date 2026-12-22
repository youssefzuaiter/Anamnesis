import { test } from "node:test";
import assert from "node:assert/strict";
import { plainText } from "@/lib/plain-text";

test("headings, bold, italics, strike and code lose their marks and keep their words", () => {
  assert.equal(plainText("# Summary\nSelf-attention **replaces** *recurrence*, ~~not~~ `lstm`."), "Summary Self-attention replaces recurrence, not lstm.");
});

test("a callout shows its title and body, not its marker; an unknown kind is left as written", () => {
  assert.equal(plainText("> [!tip] Remember\n> Queries, keys, values."), "Remember Queries, keys, values.");
  assert.equal(plainText("> [!WARNING]- Closed\n> body"), "Closed body");
  assert.equal(plainText("> [!foo] x"), "[!foo] x");
});

test("embeds and links show the note they point at, without the place", () => {
  assert.equal(plainText("Read ![[Attention paper#Why it matters]] and [[Backprop#^id]] then [[Plain]]."), "Read Attention paper and Backprop then Plain.");
  assert.equal(plainText("See [the site](https://example.com/a) and ![diagram](x.png)."), "See the site and diagram.");
});

test("list and task markers, rules and block ids go", () => {
  assert.equal(plainText("- [ ] one\n- [x] two\n1. three\n* four\n---\nlast ^abc123"), "one two three four last");
});

test("a table keeps its cells and drops the delimiter row", () => {
  assert.equal(plainText("| a | b |\n|---|:-:|\n| 1 | 2 |"), "a b 1 2");
});

test("fenced code and block maths are left out, an unclosed fence takes the rest", () => {
  assert.equal(plainText("before\n```ts\nconst x = 1\n```\nafter\n$$\nE=mc^2\n$$\nend"), "before after end");
  assert.equal(plainText("keep\n```\nnever closed\nstill code"), "keep");
});

test("words with underscores and inline maths survive", () => {
  assert.equal(plainText("use snake_case and $x_1 + y$ here, _emphasis_ too"), "use snake_case and $x_1 + y$ here, emphasis too");
});

test("hostile input is read in linear time and an empty note is empty", () => {
  assert.equal(plainText(""), "");
  for (const bad of ["[".repeat(100_000), "![[".repeat(40_000), "|".repeat(100_000), "> [!tip]".repeat(20_000), "```\n".repeat(30_000), "- ".repeat(50_000)]) {
    const t = Date.now();
    plainText(bad, 200_000);
    assert.ok(Date.now() - t < 500, `slow on ${bad.slice(0, 8)}`);
  }
});

test("only the first part of a long note is read", () => {
  const out = plainText("word ".repeat(10_000), 100);
  assert.ok(out.length <= 100);
});

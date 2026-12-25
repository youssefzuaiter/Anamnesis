import test from "node:test";
import assert from "node:assert/strict";
import { completeLink, linkTrigger, linkable, matching, MAX_LINK_QUERY } from "@/lib/link-suggest";

/** The text and the caret of a line in which `|` marks the caret. */
function read(marked: string): [text: string, caret: number] {
  const [before, after] = marked.split("|");
  return [before + after, before.length];
}
const at = (marked: string) => linkTrigger(...read(marked));

test("[[ starts a link anywhere in a line, and what follows is the search", () => {
  assert.deepEqual(at("see [[|"), { from: 6, query: "" });
  assert.deepEqual(at("a\n- see [[Cell bio|"), { from: 10, query: "Cell bio" });
  assert.deepEqual(at("![[Dia|"), { from: 3, query: "Dia" });
  assert.deepEqual(at("[[One]] and [[Tw|"), { from: 14, query: "Tw" });
});

test("no suggestions for one bracket, a finished link, another line or a place in a note", () => {
  assert.equal(at("[x|"), null);
  assert.equal(at("[[One]]|"), null);
  assert.equal(at("[[One]|"), null);
  assert.equal(at("[[One\ntwo|"), null);
  assert.equal(at("text|"), null);
  assert.equal(at("|[["), null);
});

test("none in code: a fence, or inline code still open or already closed around it", () => {
  assert.equal(at("```\n[[a|"), null);
  assert.deepEqual(at("```\nx\n```\n[[a|"), { from: 12, query: "a" });
  assert.equal(at("use `arr[[0|"), null);
  assert.deepEqual(at("use `x` then [[a|"), { from: 15, query: "a" });
});

test("a search longer than a title can be is not one", () => {
  assert.ok(at(`[[${"a".repeat(MAX_LINK_QUERY)}|`));
  assert.equal(at(`[[${"a".repeat(MAX_LINK_QUERY + 1)}|`), null);
});

const pick = (marked: string, title: string) => {
  const [text, caret] = read(marked);
  const result = completeLink(text, linkTrigger(text, caret)!.from, caret, title);
  return `${result.text.slice(0, result.caret)}|${result.text.slice(result.caret)}`;
};

test("a pick writes the title, closes the link and puts the caret after it", () => {
  assert.equal(pick("see [[ce| and more", "Cell biology"), "see [[Cell biology]]| and more");
  assert.equal(pick("![[ce|", "Cell biology"), "![[Cell biology]]|");
});

test("a pick inside a link that is already closed replaces its whole target", () => {
  assert.equal(pick("[[ce|]] x", "Cell biology"), "[[Cell biology]]| x");
  assert.equal(pick("[[ce|ll old]] x", "Cell biology"), "[[Cell biology]]| x");
  assert.equal(pick("[[ce| then [[Other]]", "Cell biology"), "[[Cell biology]]| then [[Other]]");
  assert.equal(pick("[[ce|\nnext]]", "Cell biology"), "[[Cell biology]]|\nnext]]");
});

test("a title with a bracket cannot be written as a link, so it is not offered", () => {
  assert.equal(linkable("Plain title"), true);
  assert.equal(linkable("Array [0]"), false);
  assert.equal(linkable("a\nb"), false);
});

test("an answer to an older search is narrowed to what is typed now", () => {
  const notes = [{ id: "1", title: "Cell biology", locked: false }, { id: "2", title: "Celtic music", locked: false }];
  assert.deepEqual(matching(notes, "CELL").map((n) => n.id), ["1"]);
  assert.equal(matching(notes, " ").length, 2);
  assert.equal(matching(notes, "zz").length, 0);
});

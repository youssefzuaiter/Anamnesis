import { test } from "node:test";
import assert from "node:assert/strict";
import { linkOpening, likeContaining } from "@/lib/sql-text";

test("what a person types is looked for as it is, never read as a pattern", () => {
  assert.equal(likeContaining("enzyme"), "%enzyme%");
  assert.equal(likeContaining("100%"), "%100\\%%");
  assert.equal(likeContaining("snake_case"), "%snake\\_case%");
  assert.equal(likeContaining("C:\\notes"), "%C:\\\\notes%");
});

test("a link's opening is the brackets and the title, with any spacing", () => {
  assert.equal(linkOpening("Thesis outline"), "\\[\\[\\s*Thesis\\s+outline");
  assert.equal(linkOpening("  Thesis \t outline "), "\\[\\[\\s*Thesis\\s+outline");
});

test("punctuation in a title is literal, and letters are never escaped (a backslash before a letter means something else)", () => {
  assert.equal(linkOpening("C++ (intro) a.b*"), "\\[\\[\\s*C\\+\\+\\s+\\(intro\\)\\s+a\\.b\\*");
  assert.equal(linkOpening("Çalışma 1"), "\\[\\[\\s*Çalışma\\s+1");
});

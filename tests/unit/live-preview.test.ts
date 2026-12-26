import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clampSplit,
  interpolate,
  lineAt,
  lineStart,
  movedLine,
  nextProblem,
  nextView,
  outlineOf,
  parsePrefs,
  problemLabels,
  setTask,
  type Problem,
} from "@/lib/live-preview";

test("a caret and a line number turn into each other", () => {
  const text = "one\n\nthree";
  assert.deepEqual([0, 3, 4, 5, 10].map((at) => lineAt(text, at)), [1, 1, 2, 3, 3]);
  assert.deepEqual([1, 2, 3, 9].map((line) => lineStart(text, line)), [0, 4, 5, 10]);
});

test("a line of the previewed text is found again in text typed since", () => {
  const shown = "a\nb\nc\nd";
  assert.equal(movedLine(shown, shown, 3), 3);
  assert.equal(movedLine(shown, "a\nnew\nnew\nb\nc\nd", 1), 1);
  assert.equal(movedLine(shown, "a\nnew\nnew\nb\nc\nd", 4), 6);
  assert.equal(movedLine(shown, "a\nd", 4), 2);
  // The line itself was edited: its place is kept.
  assert.equal(movedLine(shown, "a\nb!\nc\nd", 2), 2);
  // It was deleted: the nearest line that is left, never one past the end.
  assert.equal(movedLine(shown, "a\nd", 3), 2);
  assert.equal(movedLine(shown, "a", 4), 1);
});

test("ticking a box changes that box only", () => {
  const text = "- [ ] a\n  - [x] b [ ]\n1. [ ] c\n> - [X] d\n* [ ] e";
  assert.equal(setTask(text, text, 1, true), text.replace("- [ ] a", "- [x] a"));
  assert.equal(setTask(text, text, 2, false), text.replace("[x] b", "[ ] b"));
  assert.equal(setTask(text, text, 3, true), text.replace("1. [ ]", "1. [x]"));
  assert.equal(setTask(text, text, 4, false), text.replace("[X] d", "[ ] d"));
  assert.equal(setTask(text, text, 5, true), text.replace("* [ ]", "* [x]"));
});

test("a box is ticked in text that moved, and never on a line that says something else", () => {
  const shown = "- [ ] a\n- [ ] b";
  assert.equal(setTask(shown, "intro\n- [ ] a\n- [ ] b", 2, true), "intro\n- [ ] a\n- [x] b");
  // Ticked and unticked before the preview caught up.
  assert.equal(setTask(shown, "- [x] a\n- [ ] b", 1, false), shown);
  assert.equal(setTask(shown, "- [ ] a\n- [ ] changed", 2, true), null);
  assert.equal(setTask("a [ ] b", "a [ ] b", 1, true), null);
});

test("finding a box is quick on a hostile line", () => {
  const line = "> ".repeat(50_000) + "x";
  const began = performance.now();
  assert.equal(setTask(line, line, 1, true), null);
  assert.ok(performance.now() - began < 1000);
});

test("the outline lists headings outside code, with their lines", () => {
  const text = "# Top\n\n```\n# not one\n```\n## See [[Other note]] ^id\n#nope\n### End ##\n## ";
  assert.deepEqual(outlineOf(text), [
    { level: 1, text: "Top", line: 1 },
    { level: 2, text: "See Other note", line: 6 },
    { level: 3, text: "End", line: 8 },
  ]);
});

test("problems are named by kind, and pressing one goes to the next after the caret", () => {
  const link = (line: number, text: string): Problem => ({ kind: "link", line, text });
  const formula = (line: number): Problem => ({ kind: "formula", line, text: "" });
  assert.deepEqual(problemLabels([]), []);
  assert.deepEqual(problemLabels([link(2, "Momentum"), formula(5)]), [
    { kind: "formula", label: "1 formula cannot be read" },
    { kind: "link", label: "No note is called “Momentum” yet" },
  ]);
  assert.deepEqual(problemLabels([link(2, "A"), link(3, "B"), formula(5), formula(9)]), [
    { kind: "formula", label: "2 formulas cannot be read" },
    { kind: "link", label: "2 links have no note yet" },
  ]);
  const all = [link(2, "A"), formula(5), link(9, "B")];
  assert.equal(nextProblem(all, "link", 1), 2);
  assert.equal(nextProblem(all, "link", 2), 9);
  assert.equal(nextProblem(all, "link", 9), 2);
  assert.equal(nextProblem(all, "formula", 7), 5);
});

test("the views go round, without side by side on a narrow screen", () => {
  assert.deepEqual(["write", "both", "read"].map((v) => nextView(v as "write", true)), ["both", "read", "write"]);
  assert.deepEqual(["write", "read"].map((v) => nextView(v as "write", false)), ["read", "write"]);
});

test("what this browser remembers is checked before it is used", () => {
  assert.deepEqual(parsePrefs(null), { both: true, split: 50 });
  assert.deepEqual(parsePrefs('{"both":false,"split":62}'), { both: false, split: 62 });
  for (const bad of ["{", "null", "[]", '{"both":"no","split":"x"}', '{"split":null}'])
    assert.deepEqual(parsePrefs(bad), { both: true, split: 50 });
  assert.equal(parsePrefs('{"split":999}').split, 70);
  assert.deepEqual([-5, 30.4, 55, 200, NaN].map(clampSplit), [30, 30, 55, 70, 50]);
});

test("a place between two known points is worked out, and held at the ends", () => {
  const points: [number, number][] = [[1, 0], [3, 100], [3, 120], [5, 200]];
  assert.deepEqual([0, 1, 2, 4, 9].map((x) => interpolate(points, x)), [0, 0, 50, 160, 200]);
  assert.equal(interpolate([], 4), 0);
});

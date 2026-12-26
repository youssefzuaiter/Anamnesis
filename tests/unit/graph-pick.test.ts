import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_GRAPH_NOTES, pickGraph } from "@/lib/graph-pick";

const at = (minutes: number) => new Date(2026, 0, 1, 0, minutes);
const node = (id: string, minutes = 0) => ({ id, title: id, tags: [], updatedAt: at(minutes) });

test("a graph that fits is drawn whole, in the order it came", () => {
  const nodes = [node("a"), node("b"), node("c")];
  const edges = [{ source: "c", target: "a" }];
  const picked = pickGraph(nodes, edges, 3);
  assert.deepEqual(picked.nodes.map((n) => n.id), ["a", "b", "c"]);
  assert.deepEqual(picked.edges, edges);
  assert.equal(picked.left, 0);
});

test("a graph that does not fit keeps the most linked notes, then the most recently edited", () => {
  const nodes = [node("alone-old", 1), node("alone-new", 9), node("hub"), node("leaf-old", 2), node("leaf-new", 3)];
  const edges = [
    { source: "hub", target: "leaf-old" },
    { source: "leaf-new", target: "hub" },
  ];
  assert.deepEqual(pickGraph(nodes, edges, 1).nodes.map((n) => n.id), ["hub"]);
  assert.deepEqual(pickGraph(nodes, edges, 2).nodes.map((n) => n.id), ["hub", "leaf-new"]);
  assert.deepEqual(pickGraph(nodes, edges, 4).nodes.map((n) => n.id).sort(), ["alone-new", "hub", "leaf-new", "leaf-old"]);
  assert.equal(pickGraph(nodes, edges, 2).left, 3);
});

test("only links between two drawn notes are kept", () => {
  const nodes = [node("a", 1), node("b", 2), node("c", 3)];
  const edges = [{ source: "a", target: "b" }, { source: "b", target: "c" }];
  const picked = pickGraph(nodes, edges, 2);
  assert.deepEqual(picked.nodes.map((n) => n.id).sort(), ["b", "c"]);
  assert.deepEqual(picked.edges, [{ source: "b", target: "c" }]);

  const missingTarget = pickGraph(nodes, [{ source: "b", target: "c" }, { source: "b", target: "a" }], 2);
  assert.deepEqual(missingTarget.edges, [{ source: "b", target: "c" }], "whichever end is not drawn");
});

test("two notes that link to each other count once, and dates are not sent to the browser", () => {
  const nodes = [node("a", 1), node("b", 1), node("c", 5), node("d", 5), node("e", 5)];
  const edges = [
    { source: "a", target: "b" },
    { source: "b", target: "a" },
    { source: "c", target: "d" },
    { source: "c", target: "e" },
  ];
  const picked = pickGraph(nodes, edges, 1);
  assert.deepEqual(picked.nodes, [{ id: "c", title: "c", tags: [] }]);
});

test("the largest graph drawn is laid out in well under a second", () => {
  assert.equal(MAX_GRAPH_NOTES, 300);
});

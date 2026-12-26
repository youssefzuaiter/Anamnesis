import { test } from "node:test";
import assert from "node:assert/strict";
import { boardOf, computeLayout, labelText, namesThatFit, WIDTH, HEIGHT } from "@/lib/graph-layout";

const nodes = Array.from({ length: 15 }, (_, i) => ({ id: `n${i}`, title: `Note ${i}`, tags: [] }));
const edges = [[0, 1], [1, 2], [2, 0], [3, 4], [4, 5], [6, 7], [0, 8], [8, 9], [10, 11], [11, 12], [12, 10], [13, 14]].map(([a, b]) => ({ source: `n${a}`, target: `n${b}` }));

test("every position has at most two decimals, so the server and the browser print the same text", () => {
  const layout = computeLayout(nodes, edges);
  assert.equal(layout.size, nodes.length);
  for (const [id, p] of layout) {
    for (const value of [p.x, p.y]) {
      assert.ok(Number.isFinite(value), id);
      assert.ok(Math.abs(value * 100 - Math.round(value * 100)) < 1e-9, `${id}: ${value} has more than two decimals`);
    }
  }
});

test("the layout is the same every time and stays on the canvas", () => {
  const a = computeLayout(nodes, edges);
  const b = computeLayout(nodes, edges);
  assert.deepEqual([...a], [...b]);
  for (const p of a.values()) {
    assert.ok(p.x > -WIDTH && p.x < 2 * WIDTH && p.y > -HEIGHT && p.y < 2 * HEIGHT);
  }
});

test("no notes, one note and edges to missing notes do not break it", () => {
  assert.equal(computeLayout([], []).size, 0);
  assert.equal(computeLayout([nodes[0]], []).size, 1);
  assert.equal(computeLayout(nodes.slice(0, 2), [{ source: "n0", target: "ghost" }]).size, 2);
});

const tree = (n: number) => {
  const many = Array.from({ length: n }, (_, i) => ({ id: `t${i}`, title: `Title number ${i}`, tags: [] }));
  return { many, links: many.slice(1).map((node, i) => ({ source: node.id, target: `t${Math.floor(i / 3)}` })) };
};

test("a big graph settles near the board instead of flying apart", () => {
  for (const n of [60, 150, 300]) {
    const { many, links } = tree(n);
    const layout = computeLayout(many, links);
    for (const [id, p] of layout) assert.ok(Math.abs(p.x) < 4000 && Math.abs(p.y) < 4000, `${n} notes: ${id} is at ${p.x}, ${p.y}`);
    const at = new Set([...layout.values()].map((p) => `${Math.round(p.x)},${Math.round(p.y)}`));
    assert.ok(at.size > n * 0.95, `${n} notes share ${at.size} places`);
  }
});

test("the board holds every note, with room around it, and is never smaller than it was", () => {
  const { many, links } = tree(300);
  const layout = computeLayout(many, links);
  const board = boardOf(layout);
  for (const p of layout.values()) {
    assert.ok(p.x >= board.x + 20 && p.x <= board.x + board.width - 20);
    assert.ok(p.y >= board.y + 20 && p.y <= board.y + board.height - 20);
  }
  assert.deepEqual(boardOf(new Map()), { x: 0, y: 0, width: WIDTH, height: HEIGHT });
  const one = boardOf(new Map([["a", { x: WIDTH / 2, y: HEIGHT / 2 }]]));
  assert.ok(one.width >= WIDTH && one.height >= HEIGHT);
});

test("names are drawn for the most linked notes first and never over one another", () => {
  const spots = new Map([["hub", { x: 0, y: 0 }], ["close", { x: 10, y: 4 }], ["far", { x: 0, y: 200 }]]);
  const named = (id: string) => ({ id, title: "A title", tags: [] });
  assert.deepEqual([...namesThatFit([named("hub"), named("close"), named("far")], spots, 11)], ["hub", "far"]);
  assert.deepEqual([...namesThatFit([named("close"), named("hub"), named("far")], spots, 11)], ["close", "far"]);
  assert.deepEqual([...namesThatFit([named("hub"), named("far")], spots, 150)], ["hub"], "larger letters need more room");
  assert.deepEqual([...namesThatFit([named("hub"), named("far")], spots, 11, 40)], [], "a name is not cut off at the edge");
});

test("a very long title is cut, a short one is not", () => {
  assert.equal(labelText("Cell biology"), "Cell biology");
  assert.equal(labelText("x".repeat(80)), `${"x".repeat(31)}…`);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CARD_W,
  MAX_LABEL,
  MAX_NAME,
  MAX_TEXT,
  MAX_X,
  MAX_Y,
  cardHeight,
  cardMatches,
  checkCardInput,
  checkGroup,
  checkLabel,
  checkName,
  checkPoint,
  excerptOf,
  fitZoom,
  lineSegment,
  nextSlot,
  orderPair,
} from "@/lib/canvas";

const id = "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";

test("a name is 1 to 60 characters, spaces folded, no control characters", () => {
  assert.deepEqual(checkName("  ML   midterm map "), { ok: true, value: "ML midterm map" });
  for (const raw of ["", "   ", "x".repeat(MAX_NAME + 1), "a\nb", "a\u0000b", 5, null, undefined, {}]) assert.equal(checkName(raw).ok, false, String(raw));
  assert.equal(checkName("x".repeat(MAX_NAME)).ok, true);
});

test("a line label is 0 to 24 characters and may be empty", () => {
  assert.deepEqual(checkLabel("  needs  "), { ok: true, value: "needs" });
  assert.deepEqual(checkLabel(""), { ok: true, value: "" });
  assert.deepEqual(checkLabel("   "), { ok: true, value: "" });
  for (const raw of ["x".repeat(MAX_LABEL + 1), "a\nb", 5, null, undefined]) assert.equal(checkLabel(raw).ok, false, String(raw));
  assert.equal(checkLabel("x".repeat(MAX_LABEL)).ok, true);
});

test("a group is none or one of the three words", () => {
  assert.deepEqual(checkGroup("exam"), { ok: true, value: "exam" });
  assert.deepEqual(checkGroup("none"), { ok: true, value: null });
  assert.deepEqual(checkGroup(null), { ok: true, value: null });
  for (const raw of ["Exam", "red", "", 5, {}, "__proto__"]) assert.equal(checkGroup(raw).ok, false, String(raw));
});

test("a card is a note, task or image by id, or a text of its own; nothing else is accepted", () => {
  for (const kind of ["note", "task", "image"]) assert.deepEqual(checkCardInput({ kind, refId: id }), { ok: true, value: { kind, refId: id, text: null } });
  assert.deepEqual(checkCardInput({ kind: "text", text: "  Why is the mask upper triangular?  " }), { ok: true, value: { kind: "text", refId: null, text: "Why is the mask upper triangular?" } });
  const refuse = [
    { kind: "note" },
    { kind: "note", refId: "not-an-id" },
    { kind: "note", refId: id, text: "x" },
    { kind: "note", refId: id, userId: "someone" },
    { kind: "text" },
    { kind: "text", text: "   " },
    { kind: "text", text: "x".repeat(MAX_TEXT + 1) },
    { kind: "text", text: "hi", refId: id },
    { kind: "event", refId: id },
    { kind: "__proto__", refId: id },
    null,
    "note",
    [],
  ];
  for (const raw of refuse) assert.equal(checkCardInput(raw).ok, false, JSON.stringify(raw));
  assert.equal(checkCardInput({ kind: "text", text: "x".repeat(MAX_TEXT) }).ok, true);
});

test("a position is a whole number inside the board, with the card's own size kept in", () => {
  assert.deepEqual(checkPoint(10, 20, "note"), { ok: true, value: { x: 10, y: 20 } });
  assert.deepEqual(checkPoint(0, 0, "text"), { ok: true, value: { x: 0, y: 0 } });
  assert.deepEqual(checkPoint(MAX_X - CARD_W, MAX_Y - cardHeight("note"), "note"), { ok: true, value: { x: MAX_X - CARD_W, y: MAX_Y - cardHeight("note") } });
  assert.deepEqual(checkPoint(99999, -5, "note"), { ok: true, value: { x: MAX_X - CARD_W, y: 0 } });
  assert.deepEqual(checkPoint(10.6, 20.4, "note"), { ok: true, value: { x: 11, y: 20 } });
  for (const bad of [Number.NaN, Infinity, "5", null, undefined]) {
    assert.equal(checkPoint(bad, 5, "note").ok, false, String(bad));
    assert.equal(checkPoint(5, bad, "note").ok, false, String(bad));
  }
  assert.equal(checkPoint(5, 5, "event").ok, false);
});

test("a pair of cards is stored in one order, so a pair is one line", () => {
  assert.deepEqual(orderPair("b", "a"), ["a", "b"]);
  assert.deepEqual(orderPair("a", "b"), ["a", "b"]);
  assert.deepEqual(orderPair("a", "a"), ["a", "a"]);
});

test("a new card takes the first free place on a grid, left to right, then down", () => {
  const first = nextSlot([]);
  assert.deepEqual(first, { x: 24, y: 24 });
  const second = nextSlot([first]);
  assert.ok(second.x > first.x && second.y === first.y);
  // a card dragged onto the second slot keeps it taken
  assert.deepEqual(nextSlot([first, { x: second.x + 10, y: second.y + 5 }]).y, first.y);
  const many = [] as { x: number; y: number }[];
  for (let i = 0; i < 100; i += 1) many.push(nextSlot(many));
  assert.equal(new Set(many.map((p) => `${p.x},${p.y}`)).size, 100);
  for (const p of many) assert.ok(p.x >= 0 && p.x + CARD_W <= MAX_X && p.y >= 0 && p.y + 160 <= MAX_Y, `${p.x},${p.y}`);
});

test("a line runs between the centres of two cards", () => {
  const a = { x: 0, y: 0, w: 100, h: 100 };
  const b = { x: 300, y: 0, w: 100, h: 100 };
  const s = lineSegment(a, b);
  assert.equal(Math.round(s.len), 300);
  assert.equal(Math.round(s.deg), 0);
  assert.deepEqual([s.mx, s.my], [200, 50]);
  const down = lineSegment(a, { x: 0, y: 200, w: 100, h: 100 });
  assert.equal(Math.round(down.deg), 90);
  const same = lineSegment(a, a);
  assert.equal(same.len, 0);
});

test("fit-to-screen never enlarges, never goes below 40%, and steps by 5%", () => {
  const box = (x: number, y: number) => ({ x, y, w: CARD_W, h: 150 });
  assert.equal(fitZoom([box(0, 0)], 900, 640), 1);
  assert.equal(fitZoom([], 900, 640), 1);
  const z = fitZoom([box(0, 0), box(1800, 900)], 900, 640);
  assert.ok(z < 1 && z >= 0.4);
  assert.equal(Math.round(z * 20) / 20, z);
  assert.ok((1800 + CARD_W + 24) * z <= 900 + 1e-9 && (900 + 150 + 24) * z <= 640 + 1e-9);
  assert.equal(fitZoom([box(0, 0), box(20000, 20000)], 900, 640), 0.4);
});

test("a search matches the title or the excerpt, ignoring case; an empty search matches all", () => {
  assert.equal(cardMatches("", "Anything", null), true);
  assert.equal(cardMatches("   ", "Anything", null), true);
  assert.equal(cardMatches("ATTN", "an attn note", null), true);
  assert.equal(cardMatches("chain rule", "Backpropagation", "uses the Chain Rule"), true);
  assert.equal(cardMatches("zebra", "Backpropagation", "chain rule"), false);
  assert.equal(cardMatches("x", "y", null), false);
});

test("an excerpt is plain words: no marks, no code, links shown by their text, at most 120 characters", () => {
  assert.equal(excerptOf("## Heading\nSome **bold** text"), "Heading Some bold text");
  assert.equal(excerptOf("See [[Other note]] and [a site](https://example.com/x)"), "See Other note and a site");
  assert.equal(excerptOf("before\n```js\nsecret()\n```\nafter"), "before after");
  const long = excerptOf("word ".repeat(100));
  assert.ok(long.length <= 120 && long.endsWith("..."));
  assert.equal(excerptOf(""), "");
  const t = Date.now();
  excerptOf("[".repeat(100_000));
  excerptOf("[[".repeat(50_000));
  assert.ok(Date.now() - t < 1000, "hostile input stays fast");
});

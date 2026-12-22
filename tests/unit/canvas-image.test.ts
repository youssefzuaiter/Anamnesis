import { test } from "node:test";
import assert from "node:assert/strict";
import { CARD_W, MAX_X, MAX_Y, blockSlots, cardHeight } from "@/lib/canvas";
import { MAX_IMAGE_PIXELS, coverCrop, imageFilename, imageFrame, wrapText } from "@/lib/canvas-image";

const overlaps = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) < CARD_W && Math.abs(a.y - b.y) < 160;

test("a block of cards sits together below what is already on the board", () => {
  const existing = [{ x: 24, y: 24 }, { x: 900, y: 310 }];
  const slots = blockSlots(existing, 9);
  assert.equal(slots.length, 9);
  assert.equal(Math.min(...slots.map((s) => s.y)), 310 + 176, "straight below the lowest card, with no empty row between");
  assert.equal(new Set(slots.map((s) => s.x)).size, 3);
  assert.equal(new Set(slots.map((s) => s.y)).size, 3);
  assert.deepEqual(blockSlots([], 1), [{ x: 24, y: 24 }]);
  assert.deepEqual(blockSlots([], 0), []);
});

test("a hundred cards fit an empty board without touching, inside its edges", () => {
  const slots = blockSlots([], 100);
  slots.forEach((s, i) => {
    assert.ok(s.x >= 0 && s.x + CARD_W <= MAX_X && s.y >= 0 && s.y + cardHeight("note") <= MAX_Y);
    assert.ok(!slots.slice(i + 1).some((o) => overlaps(s, o)));
  });
});

test("with a card at the very bottom the new ones take free places instead", () => {
  const existing = [{ x: 24, y: MAX_Y - 150 }];
  const slots = blockSlots(existing, 20);
  assert.equal(slots.length, 20);
  assert.ok(slots.every((s) => s.y + cardHeight("note") <= MAX_Y && !overlaps(s, existing[0])));
  slots.forEach((s, i) => assert.ok(!slots.slice(i + 1).some((o) => overlaps(s, o))));
});

test("the image is cropped to the cards with a margin, at double size", () => {
  const f = imageFrame([{ x: 100, y: 200, w: 220, h: 150 }, { x: 400, y: 500, w: 220, h: 100 }]);
  assert.deepEqual(f, { x: 68, y: 168, w: 584, h: 464, scale: 2, pxW: 1168, pxH: 928 });
  assert.equal(imageFrame([]), null);
});

test("a full board stays under the pixel limit phones allow", () => {
  const f = imageFrame([{ x: 0, y: 0, w: 220, h: 150 }, { x: 2280, y: 1850, w: 220, h: 150 }])!;
  assert.ok(f.pxW * f.pxH <= MAX_IMAGE_PIXELS);
  assert.ok(f.scale > 1.5);
});

const byLength = (s: string) => s.length;
test("words wrap, a long word is broken, and what does not fit ends in an ellipsis", () => {
  assert.deepEqual(wrapText("one two three", 7, 3, byLength), ["one two", "three"]);
  assert.deepEqual(wrapText("one two three four", 7, 2, byLength), ["one two", "three…"]);
  assert.deepEqual(wrapText("abcdefghij", 4, 3, byLength), ["abcd", "efgh", "ij"]);
  assert.deepEqual(wrapText("abcdefghijklmn", 4, 2, byLength), ["abcd", "efg…"]);
  assert.deepEqual(wrapText("   ", 4, 2, byLength), []);
  assert.ok(wrapText("a 😀😀😀😀", 3, 3, byLength).every((l) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(l)));
});

test("wrapping hostile text is quick", () => {
  const start = performance.now();
  wrapText("x".repeat(100_000), 30, 3, byLength);
  wrapText("x ".repeat(50_000), 30, 3, byLength);
  assert.ok(performance.now() - start < 500);
});

test("a picture fills its frame without being stretched", () => {
  assert.deepEqual(coverCrop(400, 100, 200, 100), { sx: 100, sy: 0, sw: 200, sh: 100 });
  assert.deepEqual(coverCrop(100, 400, 200, 100), { sx: 0, sy: 175, sw: 100, sh: 50 });
});

test("the file is named after the board, without characters a disk refuses", () => {
  assert.equal(imageFilename("Midterm map"), "Midterm map.png");
  assert.equal(imageFilename('a/b\\c:d*e?"<>|'), "a b c d e.png");
  assert.equal(imageFilename("../.."), "board.png");
  assert.equal(imageFilename("Sınav özeti"), "Sınav özeti.png");
});

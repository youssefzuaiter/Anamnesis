import { test } from "node:test";
import assert from "node:assert/strict";
import { TONES, checkTone, dueTone, kindTone, optionTone, toneVars } from "@/lib/palette";

test("there are six tones and only those are accepted", () => {
  assert.deepEqual([...TONES], ["gray", "teal", "blue", "amber", "red", "plum"]);
  assert.deepEqual(checkTone("plum"), { ok: true, value: "plum" });
  assert.deepEqual(checkTone(null), { ok: true, value: null });
  assert.deepEqual(checkTone("none"), { ok: true, value: null });
  for (const bad of ["Teal", "pink", "", 3, {}, "__proto__", "gray "]) assert.equal(checkTone(bad).ok, false, String(bad));
});

test("a card's tone is the picked one, else its kind's", () => {
  assert.equal(kindTone("note", null), "teal");
  assert.equal(kindTone("task", null), "blue");
  assert.equal(kindTone("image", null), "plum");
  assert.equal(kindTone("text", null), "amber");
  assert.equal(kindTone("note", "red"), "red");
  assert.equal(kindTone("unknown", null), "gray");
});

test("a select option takes the tone of its place in the list and wraps round", () => {
  const options = ["Backlog", "Reading", "Review", "Done", "Dropped", "Idea", "Later"];
  assert.equal(optionTone(options, "Backlog"), "gray");
  assert.equal(optionTone(options, "Reading"), "teal");
  assert.equal(optionTone(options, "Idea"), "plum");
  assert.equal(optionTone(options, "Later"), "gray");
  assert.equal(optionTone(options, "Missing"), null);
});

test("a due date is overdue, soon, or plain, counted in whole days", () => {
  const today = "2026-12-22";
  assert.equal(dueTone("2026-12-21", today), "over");
  assert.equal(dueTone("2026-12-22", today), "soon");
  assert.equal(dueTone("2026-12-24", today), "soon");
  assert.equal(dueTone("2026-12-25", today), "none");
  assert.equal(dueTone("2027-01-01", today), "none");
  assert.equal(dueTone("2026-02-30", today), "none");
  assert.equal(dueTone("not a date", today), "none");
  assert.equal(dueTone("2025-12-31", "2026-01-01"), "over");
});

test("the css variables of a tone are the same names the stylesheet defines", () => {
  assert.deepEqual(toneVars("teal"), { backgroundColor: "var(--tone-teal-bg)", color: "var(--tone-teal-ink)", borderColor: "var(--tone-teal-edge)" });
});

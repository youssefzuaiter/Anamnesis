import { test } from "node:test";
import assert from "node:assert/strict";
import { LADDER_DAYS, advanceStep, dueAfter, isDue, sayWhen, snoozeUntil } from "@/lib/note-resurface";

const day = (iso: string) => new Date(`${iso}T09:00:00`);

test("the ladder widens and the first step is tomorrow", () => {
  assert.deepEqual([...LADDER_DAYS], [1, 3, 7, 14, 30, 60, 120, 240]);
  assert.deepEqual(dueAfter(0, day("2026-12-22")), day("2026-12-23"));
  assert.deepEqual(dueAfter(2, day("2026-12-22")), day("2022-12-29".replace("2022", "2026")));
});

test("a step beyond the ladder repeats the last interval, and a bad step is the first", () => {
  assert.deepEqual(dueAfter(99, day("2026-01-01")), dueAfter(LADDER_DAYS.length - 1, day("2026-01-01")));
  assert.deepEqual(dueAfter(-3, day("2026-01-01")), dueAfter(0, day("2026-01-01")));
  assert.deepEqual(dueAfter(Number.NaN, day("2026-01-01")), dueAfter(0, day("2026-01-01")));
});

test("days are calendar days, so a change of clocks does not move the time of day", () => {
  const before = new Date(2026, 2, 28, 9, 0, 0); // the night Europe changes its clocks
  const next = dueAfter(1, before);
  assert.equal(next.getHours(), 9);
  assert.equal(next.getDate(), 31);
});

test("advancing stops at the last step; snoozing is tomorrow and never advances", () => {
  assert.equal(advanceStep(0), 1);
  assert.equal(advanceStep(LADDER_DAYS.length - 1), LADDER_DAYS.length - 1);
  assert.equal(advanceStep(500), LADDER_DAYS.length - 1);
  assert.deepEqual(snoozeUntil(day("2026-12-31")), day("2027-01-01"));
});

test("due means the moment has come, exactly", () => {
  const at = day("2026-12-22");
  assert.equal(isDue(at, at), true);
  assert.equal(isDue(at, new Date(at.getTime() - 1)), false);
});

test("the words say what happens next", () => {
  assert.equal(sayWhen(0), "Comes back tomorrow");
  assert.equal(sayWhen(1), "Then in 3 days");
  assert.equal(sayWhen(LADDER_DAYS.length - 1), "Then in 240 days, and again after that");
  assert.equal(sayWhen(-1), "Comes back tomorrow");
});

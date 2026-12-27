import { test } from "node:test";
import assert from "node:assert/strict";
import { fromSm2, nextMemory, parseCardSchedule, scheduleFsrs, type FsrsCard, type Memory } from "@/lib/fsrs";
import { scheduleReview, type ReviewGrade } from "@/lib/spaced-repetition";

const at = (iso: string) => new Date(iso); // no Z: local time, as the due dates are
const NOW = at("2026-09-14T12:00:00");
const daysBefore = (n: number) => { const d = new Date(NOW); d.setDate(d.getDate() - n); return d; };
const fresh: FsrsCard = { easeFactor: 2.5, intervalDays: 0, repetitions: 0, stability: null, difficulty: null, lastReviewed: null };
const known: FsrsCard = { easeFactor: 2.5, intervalDays: 10, repetitions: 3, stability: 10, difficulty: 5, lastReviewed: daysBefore(10) };

/** The reference implementation's own expected values (py-fsrs, tests/test_basic.py). */
test("the memory after a run of answers is the reference implementation's", () => {
  const grades: ReviewGrade[] = ["again", "good", "good", "good", "good", "good"];
  const gaps = [0, 0, 1, 3, 8, 21];
  let memory: Memory | null = null;
  grades.forEach((grade, i) => { memory = nextMemory(memory, gaps[i], grade); });
  assert.ok(Math.abs(memory!.stability - 53.62691) < 1e-4, String(memory!.stability));
  assert.ok(Math.abs(memory!.difficulty - 6.3574867) < 1e-4, String(memory!.difficulty));
});

test("the intervals of a long run, lapses included, are the reference implementation's", () => {
  const g = "good", a = "again";
  const grades: ReviewGrade[] = [g, g, g, g, g, g, a, a, g, g, g, g, g];
  const expected = [0, 2, 11, 46, 163, 498, 0, 0, 2, 4, 7, 12, 21]; // its first is 0 because it has a learning step; ours starts at once
  let memory: Memory | null = null;
  grades.forEach((grade, i) => {
    memory = nextMemory(memory, i === 0 ? 0 : expected[i - 1], grade);
    if (expected[i] > 0) assert.equal(Math.round(memory.stability), expected[i], `answer ${i + 1}`);
  });
});

test("ten easy answers at once bring the difficulty to its floor, and hard on the same day never shrinks the memory", () => {
  let memory: Memory | null = null;
  for (let i = 0; i < 10; i++) memory = nextMemory(memory, 0, "easy");
  assert.equal(memory!.difficulty, 1);
  const good = nextMemory(null, 0, "good");
  assert.equal(nextMemory(good, 0, "hard").stability, good.stability);
  assert.ok(nextMemory(good, 0, "again").stability < good.stability);
});

test("hard earns 0.6014 of what good does, and easy 1.8729 times as much", () => {
  const gain = (grade: ReviewGrade) => nextMemory({ stability: 10, difficulty: 5 }, 10, grade).stability - 10;
  assert.ok(Math.abs(gain("hard") / gain("good") - 0.6014) < 1e-9);
  assert.ok(Math.abs(gain("easy") / gain("good") - 1.8729) < 1e-9);
});

test("a new card is given 1, 2 or 8 days, and again brings it back in ten minutes", () => {
  const days = (grade: ReviewGrade) => scheduleFsrs(fresh, grade, NOW).intervalDays;
  assert.deepEqual([days("again"), days("hard"), days("good"), days("easy")], [0, 1, 2, 8]);
  assert.equal(scheduleFsrs(fresh, "again", NOW).dueAt.getTime() - NOW.getTime(), 600_000);
  assert.equal(scheduleFsrs(fresh, "good", NOW).dueAt.getTime(), at("2026-09-16T00:00:00").getTime());
});

test("a card answered late earns more than one answered on time, and one answered early earns less", () => {
  const after = (days: number) => scheduleFsrs({ ...known, lastReviewed: daysBefore(days) }, "good", NOW).intervalDays;
  assert.ok(after(2) < after(10) && after(10) < after(30), [after(2), after(10), after(30)].join());
});

test("days are counted on the calendar: last night to this morning is one day, this morning to tonight is none", () => {
  const overnight = scheduleFsrs({ ...known, lastReviewed: at("2026-09-13T23:30:00") }, "good", at("2026-09-14T08:00:00"));
  const sameDay = scheduleFsrs({ ...known, lastReviewed: at("2026-09-14T00:30:00") }, "good", at("2026-09-14T23:30:00"));
  assert.equal(overnight.stability, nextMemory({ stability: 10, difficulty: 5 }, 1, "good").stability);
  assert.equal(sameDay.stability, nextMemory({ stability: 10, difficulty: 5 }, 0, "good").stability);
});

test("a last review in the future (a clock that was wrong) counts as today", () => {
  const next = scheduleFsrs({ ...known, lastReviewed: daysBefore(-5) }, "good", NOW);
  assert.equal(next.stability, nextMemory({ stability: 10, difficulty: 5 }, 0, "good").stability);
});

test("a card carried over keeps its interval as its memory, and answered good on its day grows as SM-2 would have grown it", () => {
  for (const [ease, interval] of [[2.5, 10], [2.5, 60], [2.2, 30], [1.8, 15]]) {
    const memory = fromSm2(ease, interval);
    assert.equal(memory.stability, interval);
    assert.ok(Math.abs(nextMemory(memory, interval, "good").stability / interval - ease) < 1e-9, `${ease} at ${interval}`);
  }
  assert.ok(fromSm2(1.5, 30).difficulty > fromSm2(2.5, 30).difficulty, "a card that was hard stays hard");
});

test("carrying over stays within bounds: an extreme ease, an extreme interval, a card just failed", () => {
  for (const ease of [1.3, 2.5, 5]) for (const interval of [0, 1, 730, 36_500]) {
    const { stability, difficulty } = fromSm2(ease, interval);
    assert.ok(stability > 0 && Number.isFinite(stability) && difficulty >= 1 && difficulty <= 10, `${ease} ${interval}`);
  }
  const failed: FsrsCard = { ...fresh, easeFactor: 2.0, lastReviewed: daysBefore(0) };
  assert.ok(scheduleFsrs(failed, "good", NOW).intervalDays <= 2, "a card just failed is not treated as a new one that is known");
  assert.equal(scheduleFsrs(failed, "good", NOW).stability, nextMemory(fromSm2(2.0, 0), 0, "good").stability);
});

test("a card carried over with no review date is taken as due on its day", () => {
  const next = scheduleFsrs({ ...known, stability: null, difficulty: null, lastReviewed: null }, "good", NOW);
  assert.equal(next.intervalDays, 25);
});

test("the memory a card already has is used, not its old numbers; half a memory is none", () => {
  const next = scheduleFsrs({ ...known, stability: 40, difficulty: 5, lastReviewed: daysBefore(40) }, "good", NOW);
  assert.equal(next.stability, nextMemory({ stability: 40, difficulty: 5 }, 40, "good").stability);
  const half = scheduleFsrs({ ...known, stability: 40, difficulty: null }, "good", NOW);
  assert.equal(half.stability, nextMemory(fromSm2(2.5, 10), 10, "good").stability);
});

test("the old numbers are kept up, so going back to the classic schedule goes on from here", () => {
  for (const grade of ["again", "hard", "good", "easy"] as const) {
    const next = scheduleFsrs(known, grade, NOW);
    const classic = scheduleReview(known, grade, NOW);
    assert.deepEqual([next.easeFactor, next.repetitions], [classic.easeFactor, classic.repetitions]);
  }
});

test("a wait is a whole number of days from 1 to 730, and a better answer never waits less", () => {
  const order = ["again", "hard", "good", "easy"] as const;
  for (const stability of [0.001, 0.5, 3, 50, 700, 36_500]) for (const difficulty of [1, 5.5, 10]) for (const gap of [0, 1, 30, 400]) {
    const waits = order.map((grade) => scheduleFsrs({ ...known, stability, difficulty, lastReviewed: daysBefore(gap) }, grade, NOW).intervalDays);
    assert.equal(waits[0], 0);
    for (const wait of waits.slice(1)) assert.ok(Number.isInteger(wait) && wait >= 1 && wait <= 730, `${wait}`);
    assert.deepEqual(waits, [...waits].sort((a, b) => a - b), `${stability} ${difficulty} ${gap}: ${waits}`);
  }
});

test("a thousand failures leave a number that can be stored", () => {
  let memory = nextMemory(null, 0, "again");
  for (let i = 0; i < 1000; i++) memory = nextMemory(memory, 1, "again");
  assert.ok(memory.stability >= 0.001 && memory.difficulty <= 10);
});

test("the schedule is the classic one unless it is exactly the other", () => {
  assert.equal(parseCardSchedule("fsrs"), "fsrs");
  for (const raw of [null, undefined, "", "FSRS", "sm2", 1, {}]) assert.equal(parseCardSchedule(raw), "sm2");
});

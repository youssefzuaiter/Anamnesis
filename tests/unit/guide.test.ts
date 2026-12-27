import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PRACTICE_TEXT,
  askIdeas,
  guideSteps,
  noFacts,
  onlyPractice,
  parseGuide,
  practiceChecks,
  practiceDone,
  tidyDue,
} from "@/lib/guide";

const solved = PRACTICE_TEXT.replace("- [ ]", "- [x]").replace("b^2$$", () => "b^2}$$") + "[[Your first link]]";

test("the practice text starts with nothing done, and each change ticks its own line", () => {
  assert.deepEqual(practiceChecks(PRACTICE_TEXT), [false, false, false]);
  assert.deepEqual(practiceChecks(PRACTICE_TEXT.replace("- [ ]", "- [x]")), [true, false, false]);
  assert.deepEqual(practiceChecks(PRACTICE_TEXT.replace("- [ ]", "- [X]")), [true, false, false]);
  assert.deepEqual(practiceChecks(PRACTICE_TEXT.replace("b^2$$", () => "b^2}$$")), [false, true, false]);
  assert.deepEqual(practiceChecks(PRACTICE_TEXT + "[["), [false, false, false], "an open bracket is not a link yet");
  assert.deepEqual(practiceChecks(PRACTICE_TEXT + "[[Essay outline]]"), [false, false, true]);
  assert.equal(practiceDone(solved), true);
  assert.equal(practiceDone(PRACTICE_TEXT), false);
});

test("spaces in the formula and Windows line ends change nothing; a link to itself does not count", () => {
  assert.deepEqual(practiceChecks(PRACTICE_TEXT.replace("$$\\sqrt{a^2 + b^2$$", () => "$$ \\sqrt{ a^2+b^2 } $$").replace(/\n/g, "\r\n")), [false, true, false]);
  assert.deepEqual(practiceChecks(PRACTICE_TEXT + "[[practice note]]"), [false, false, false]);
});

test("reading the last line of a practice note stays quick, whatever was typed there", () => {
  const started = performance.now();
  assert.equal(onlyPractice(PRACTICE_TEXT + "[[ ".repeat(24) + "]"), false);
  assert.equal(onlyPractice(PRACTICE_TEXT + "[[ ".repeat(30_000) + "]"), false);
  assert.equal(onlyPractice(PRACTICE_TEXT + "[[a]] ".repeat(15_000) + "]"), false);
  assert.ok(performance.now() - started < 500, `took ${Math.round(performance.now() - started)} ms`);
  assert.equal(onlyPractice(PRACTICE_TEXT + "[[One]]  [[Two]] [[ thr"), true);
  assert.equal(onlyPractice(PRACTICE_TEXT + "[[One]] and my own words"), false);
});

test("a practice note that holds only the exercise is not the person's own writing", () => {
  assert.equal(onlyPractice(PRACTICE_TEXT), true);
  assert.equal(onlyPractice(solved), true);
  assert.equal(onlyPractice(""), true);
  assert.equal(onlyPractice(solved + "\n\nMy own line"), false);
  assert.equal(onlyPractice(PRACTICE_TEXT.replace("Change anything here.", "Milk, eggs")), false);
});

test("a stored guide is read leniently: null means never started, nonsense never throws", () => {
  assert.equal(parseGuide(null), null);
  assert.equal(parseGuide(undefined), null);
  assert.deepEqual(parseGuide("x"), { hidden: true, done: [] }, "unreadable: started, and out of the way");
  assert.deepEqual(parseGuide({ hidden: false, done: ["note", "nope", 3] }), { hidden: false, done: ["note"] });
});

test("the steps follow the facts, keep what was done before, and differ for Work", () => {
  const school = guideSteps("school", noFacts, []);
  assert.deepEqual(school.map((s) => s.id), ["note", "practice", "task", "card", "ask"]);
  assert.ok(school.every((s) => !s.done));
  assert.deepEqual(guideSteps("work", noFacts, []).map((s) => s.id), ["note", "practice", "task", "plan", "ask"]);
  assert.equal(guideSteps("both", noFacts, [])[3].id, "card");
  const some = guideSteps("school", { ...noFacts, task: true }, ["practice"]);
  assert.deepEqual(some.filter((s) => s.done).map((s) => s.id), ["practice", "task"]);
});

test("the sample data is asked about once, two weeks on, and not after it was kept", () => {
  const addedAt = new Date(2026, 11, 1, 9);
  const day = (n: number) => new Date(addedAt.getTime() + n * 86_400_000);
  assert.equal(tidyDue({ addedAt, kept: false, area: "school" }, day(13.9)), false);
  assert.equal(tidyDue({ addedAt, kept: false, area: "school" }, day(14)), true);
  assert.equal(tidyDue({ addedAt, kept: true, area: "school" }, day(30)), false);
  assert.equal(tidyDue({ addedAt, kept: false, area: null }, day(30)), false, "two practice notes are not worth a question");
});

test("the assistant's questions fit the notes that exist", () => {
  assert.deepEqual(askIdeas({ sampleArea: null, practice: false, titles: [] }), []);
  assert.deepEqual(askIdeas({ sampleArea: null, practice: true, titles: [] }), ["What is in my notes so far?"]);
  assert.deepEqual(askIdeas({ sampleArea: null, practice: true, titles: ["Thesis"] }), ["What does my note “Thesis” say?"]);
  assert.equal(askIdeas({ sampleArea: null, practice: false, titles: ["A", "B", "C"] }).length, 3);
  assert.equal(askIdeas({ sampleArea: "work", practice: true, titles: ["A"] })[0], "What is left before the launch?");
  const long = askIdeas({ sampleArea: null, practice: false, titles: ["x".repeat(200)] })[0];
  assert.ok(long.length < 100);
});

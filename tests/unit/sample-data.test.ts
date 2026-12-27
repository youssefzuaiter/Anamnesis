import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleOffer, sampleSet, sampleWords, type SampleArea } from "@/lib/sample-data";
import { PRACTICE_TITLE, SAMPLE_QUESTIONS } from "@/lib/guide";
import { parseWikiLinks } from "@/lib/wiki-links";

const NOW = new Date(2026, 11, 27, 9, 30);
const AREAS: SampleArea[] = ["school", "work", "both"];
const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

test("each set holds what its card promises", () => {
  const count = (a: SampleArea) => {
    const s = sampleSet(a, NOW);
    return { notes: s.notes.length, tasks: s.tasks.length, events: s.events.length, cards: s.cards.length, course: !!s.course, project: !!s.project };
  };
  assert.deepEqual(count("school"), { notes: 6, tasks: 5, events: 3, cards: 8, course: true, project: false });
  assert.deepEqual(count("work"), { notes: 6, tasks: 6, events: 3, cards: 0, course: false, project: true });
  assert.deepEqual(count("both"), { notes: 8, tasks: 8, events: 5, cards: 8, course: true, project: true });
});

test("every link opens a note of the same set, and every card and task names one that is there", () => {
  for (const area of AREAS) {
    const s = sampleSet(area, NOW);
    const titles = new Set(s.notes.map((n) => n.title));
    assert.equal(titles.size, s.notes.length, "no title twice");
    assert.ok(titles.has(PRACTICE_TITLE));
    for (const n of s.notes) for (const link of parseWikiLinks(n.content)) assert.ok(titles.has(link), `${area}: ${n.title} links to ${link}`);
    for (const c of s.cards) assert.ok(titles.has(c.note), c.note);
    for (const x of [...s.notes, ...s.tasks, ...s.events]) {
      if (x.under === "course") assert.ok(s.course);
      if (x.under === "project") assert.ok(s.project);
    }
  }
});

test("dates are around today: something happens today, nothing is overdue, the exam is ahead", () => {
  for (const area of AREAS) {
    const s = sampleSet(area, NOW);
    assert.ok(s.events.some((e) => day(e.start) === day(NOW)));
    assert.ok(s.events.every((e) => e.end > e.start && day(e.start) >= day(NOW)));
    assert.ok(s.tasks.every((t) => day(t.due) >= day(NOW)));
    if (s.course) assert.ok(s.course.exam > NOW);
  }
});

test("only the study set has a planned block, so planning a week is still to do for Work", () => {
  assert.equal(sampleSet("work", NOW).tasks.filter((t) => t.block).length, 0);
  assert.equal(sampleSet("school", NOW).tasks.filter((t) => t.block).length, 1);
});

test("each suggested question has its answer in the notes", () => {
  // The words an answer needs; a question whose note was reworded away fails here.
  const needs: Record<string, RegExp> = {
    "Why do I forget things so quickly?": /first day/i,
    "What was lecture 3 about?": /forgetting curve/i,
    "What is my essay going to argue?": /argue/i,
    "What is left before the launch?": /- \[ \]/,
    "What did we decide in the design meeting?": /decided/i,
    "Which pricing ideas did I write down?": /yearly/i,
  };
  for (const area of AREAS) {
    const text = sampleSet(area, NOW).notes.map((n) => n.content).join("\n");
    assert.equal(SAMPLE_QUESTIONS[area].length, 3);
    for (const q of SAMPLE_QUESTIONS[area]) assert.match(text, needs[q], `${area}: ${q}`);
  }
});

test("counts read as a sentence, without what is not there", () => {
  assert.equal(sampleWords({ notes: 6, tasks: 5, events: 3, courses: 1, projects: 0, cards: 8 }), "6 notes, 5 tasks, 3 events, 1 course and 8 flashcards");
  assert.equal(sampleWords({ notes: 1, tasks: 0, events: 0, courses: 0, projects: 0, cards: 0 }), "1 note");
  assert.equal(sampleWords({ notes: 2, tasks: 0, events: 0, courses: 0, projects: 1, cards: 0 }), "2 notes and 1 project");
  assert.equal(sampleWords({ notes: 0, tasks: 0, events: 0, courses: 0, projects: 0, cards: 0 }), "nothing");
});

test("the welcome card's list is counted from the set", () => {
  assert.deepEqual(sampleOffer("school", NOW), ["6 notes, one to practise in", "5 tasks and 3 events around today", "1 course with an exam date", "8 flashcards ready to review"]);
  assert.deepEqual(sampleOffer("work", NOW), ["6 notes, one to practise in", "6 tasks and 3 events around today", "1 project with a board"]);
  assert.equal(sampleOffer("both", NOW)[2], "1 course and 1 project");
});

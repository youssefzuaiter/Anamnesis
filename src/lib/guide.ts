/**
 * The first-run guide's rules (ROADMAP item 83): the five first steps, the practice note, and when the sample data is asked about.
 * Pure, and shared by the browser and the server. The sample contents are in `sample-data.ts`, which only the server needs.
 */
import { z } from "zod";
import { normalizeTitle, parseWikiLinks } from "@/lib/wiki-links";
import type { Areas } from "@/lib/areas";

export const STEP_IDS = ["note", "practice", "task", "card", "plan", "ask"] as const;
export type StepId = (typeof STEP_IDS)[number];

/** What is stored for an account. Whether a step is done is read from the person's own rows; `done` keeps those whose rows have since gone. */
export type Guide = { hidden: boolean; done: StepId[] };
export type StepFacts = Record<StepId, boolean>;
export type Step = { id: StepId; title: string; hint: string; act: string; done: boolean };

export const noFacts: StepFacts = { note: false, practice: false, task: false, card: false, plan: false, ask: false };

const isStep = (value: unknown): value is StepId => (STEP_IDS as readonly unknown[]).includes(value);
const storedGuide = z.object({ hidden: z.boolean(), done: z.array(z.unknown()) });

/** Null means the account never chose how to start. A value that cannot be read counts as started and hidden, so it is never in the way. */
export function parseGuide(raw: unknown): Guide | null {
  if (raw === null || raw === undefined) return null;
  const parsed = storedGuide.safeParse(raw);
  if (!parsed.success) return { hidden: true, done: [] };
  return { hidden: parsed.data.hidden, done: parsed.data.done.filter(isStep) };
}

const STEPS: Record<StepId, Omit<Step, "id" | "done">> = {
  note: { title: "Write your first note", hint: "A line is enough. It saves to this server only.", act: "Write" },
  practice: { title: "Try the practice note", hint: "Tick a box, mend a formula and link two notes.", act: "Open" },
  task: { title: "Add a task with a date", hint: "It shows on Today when it is due.", act: "Add" },
  card: { title: "Review a flashcard", hint: "Answer it, then say how well you knew it.", act: "Review" },
  plan: { title: "Plan your week", hint: "Give your tasks a time in the calendar.", act: "Plan" },
  ask: { title: "Ask the assistant", hint: "It answers from your notes and shows which ones.", act: "Ask" },
};

export function guideSteps(areas: Areas, facts: StepFacts, before: StepId[]): Step[] {
  const ids: StepId[] = ["note", "practice", "task", areas === "work" ? "plan" : "card", "ask"];
  return ids.map((id) => ({ id, ...STEPS[id], done: facts[id] || before.includes(id) }));
}

export const PRACTICE_TITLE = "Practice note";
export const PRACTICE_TEXT = [
  "Change anything here.",
  "",
  "- [ ] Tick this box",
  "",
  "Add the missing } to this formula:",
  "$$\\sqrt{a^2 + b^2$$",
  "",
  "Link to another note. Type two square brackets here: ",
].join("\n");
export const PRACTICE_THINGS = [
  "Tick the box, in the text or in the preview",
  "Add the missing } so the formula is drawn",
  "Type [[ on the last line and pick a note",
] as const;

/** Which of `PRACTICE_THINGS` the text shows done. */
export function practiceChecks(text: string): [boolean, boolean, boolean] {
  return [
    /^- \[x\] /im.test(text),
    text.replace(/\s/g, "").includes("$$\\sqrt{a^2+b^2}$$"),
    parseWikiLinks(text).some((title) => normalizeTitle(title) !== normalizeTitle(PRACTICE_TITLE)),
  ];
}

export const practiceDone = (text: string) => practiceChecks(text).every(Boolean);

/** True while a practice note holds nothing but the exercise, in any state: then removing it loses no one's writing. */
export function onlyPractice(text: string): boolean {
  const last = "Link to another note. Type two square brackets here:";
  const known = new Set(PRACTICE_TEXT.split("\n").map((line) => line.trim()));
  return text.split(/\r?\n/).every((raw) => {
    const line = raw.trim().replace(/^- \[x\]/i, "- [ ]");
    if (known.has(line)) return true;
    if (line.startsWith("$$\\sqrt{") && line.replace(/\s/g, "").length <= 24) return true;
    // Spaces are matched in one place only (a link's body, or after its `]]`): in two, each `[[ ` doubled the work.
    return line.startsWith(last) && /^\s*(?:\[\[[^[\]]*(?:\]\]\s*)?)*$/.test(line.slice(last.length));
  });
}

export const TIDY_AFTER_DAYS = 14;

/** Whether Today asks, once, if the sample data is still wanted. Nothing is ever removed without an answer. */
export function tidyDue(sample: { addedAt: Date; kept: boolean; area: Areas | null }, now: Date): boolean {
  return sample.area !== null && !sample.kept && now.getTime() - sample.addedAt.getTime() >= TIDY_AFTER_DAYS * 86_400_000;
}

/** Questions the sample notes can answer. `tests/unit/sample-data.test.ts` checks that they do. */
export const SAMPLE_QUESTIONS: Record<Areas, readonly string[]> = {
  school: ["Why do I forget things so quickly?", "What was lecture 3 about?", "What is my essay going to argue?"],
  work: ["What is left before the launch?", "What did we decide in the design meeting?", "Which pricing ideas did I write down?"],
  both: ["Why do I forget things so quickly?", "What was lecture 3 about?", "What is left before the launch?"],
};

const TITLE_LENGTH = 60;
const short = (title: string) => (title.length > TITLE_LENGTH ? `${title.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : title);

/** What the assistant offers to be asked. `titles` are the person's own newest notes. Empty means there is nothing to answer from. */
export function askIdeas(has: { sampleArea: Areas | null; practice: boolean; titles: string[] }): string[] {
  if (has.sampleArea) return [...SAMPLE_QUESTIONS[has.sampleArea]];
  if (has.titles.length === 0) return has.practice ? ["What is in my notes so far?"] : [];
  const ideas = has.titles.slice(0, 2).map((title) => `What does my note “${short(title)}” say?`);
  return has.titles.length > 2 ? [...ideas, "What have I been writing about lately?"] : ideas;
}

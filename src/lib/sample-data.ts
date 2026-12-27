/**
 * The sample workspace a new account can start with (ROADMAP item 83). Pure data and dates: `sample-service.ts` writes it, marks it as sample and takes
 * it away again. Everything is dated around `now`, so Today, the calendar and the cards have something to show.
 */
import type { Areas } from "@/lib/areas";
import type { ProjectCategory, TaskPriority, TaskStatus } from "@/lib/domain";
import { PRACTICE_TEXT, PRACTICE_TITLE } from "@/lib/guide";

export type SampleArea = Areas;
type Under = "course" | "project" | null;

export type SampleNote = { title: string; content: string; tags: string[]; under: Under };
export type SampleTask = {
  title: string;
  description: string | null;
  due: Date;
  minutes: number;
  priority: TaskPriority;
  status: TaskStatus;
  under: Under;
  /** A time already planned in the calendar. */
  block: { start: Date; end: Date } | null;
};
export type SampleEvent = { title: string; description: string | null; start: Date; end: Date; location: string | null; under: Under };
export type SampleSet = {
  course: { code: string; title: string; term: string; examTitle: string; examWeight: number; exam: Date } | null;
  project: { title: string; category: ProjectCategory } | null;
  notes: SampleNote[];
  tasks: SampleTask[];
  events: SampleEvent[];
  /** `note` is the title of the sample note the card belongs to. */
  cards: { note: string; question: string; answer: string }[];
};

const note = (under: Under, title: string, tags: string[], lines: string[]): SampleNote => ({ title, content: lines.join("\n"), tags, under });

const SCHOOL_NOTES: SampleNote[] = [
  note("course", "How memory works", ["psychology"], [
    "Memory has three stages: **encoding** (taking something in), **storage** (keeping it) and **retrieval** (getting it back).",
    "",
    "Most forgetting happens in the first day. Looking at something again after a day, and then after a few days, slows it down.",
    "",
    "> [!tip] What this means for studying",
    "> Three short reviews on different days beat one long evening.",
    "",
    "See also [[Lecture 3: forgetting curves]] and [[Working memory]].",
  ]),
  note("course", "Lecture 3: forgetting curves", ["psychology", "lecture"], [
    "The lecture was about the forgetting curve: how quickly a memory fades when nothing is done to keep it.",
    "",
    "- Hermann Ebbinghaus measured it on himself in 1885, with lists of made-up syllables.",
    "- The drop is steep at first and then levels off.",
    "- Every review makes the next drop slower. This is the **spacing effect**.",
    "",
    "A common way to write the curve, where $S$ is how strong the memory is:",
    "",
    "$$R = e^{-t/S}$$",
    "",
    "Background: [[How memory works]]",
  ]),
  note("course", "Essay outline", ["psychology", "essay"], [
    "I will argue that short reviews spread over weeks work better than one long session before the exam.",
    "",
    "1. What forgetting looks like, from [[Lecture 3: forgetting curves]]",
    "2. Why testing yourself is stronger than reading again",
    "3. The other side: cramming can work for a test tomorrow",
    "4. What a student should do on Monday",
    "",
    "- [x] Choose the question",
    "- [ ] Find two more papers",
    "- [ ] Write the introduction",
  ]),
  note("course", "Working memory", ["psychology"], [
    "Working memory holds what you are thinking about right now, for a few seconds.",
    "",
    "| | Short-term store | Long-term store |",
    "| --- | --- | --- |",
    "| Size | About 4 things at once | No known limit |",
    "| Lasts | Seconds | Up to a lifetime |",
    "",
    "Grouping things helps: a phone number is easier as three groups than as ten digits.",
    "",
    "Part of [[How memory works]].",
  ]),
  note("course", "Questions for the exam", ["psychology", "exam"], [
    "Things I should be able to explain without looking:",
    "",
    "- [ ] The three stages in [[How memory works]]",
    "- [ ] What the curve in [[Lecture 3: forgetting curves]] shows",
    "- [ ] Why [[Working memory]] is small",
    "",
    "Ask in class: is the exam only about lectures 1 to 6?",
  ]),
];

const WORK_NOTES: SampleNote[] = [
  note("project", "Launch checklist", ["launch"], [
    "What is left before the launch:",
    "",
    "- [x] Choose the launch date",
    "- [ ] Send the launch email draft for comments",
    "- [ ] Review the pricing page, see [[Ideas for the pricing page]]",
    "- [ ] Test the sign-up form one last time",
    "",
    "What was agreed: [[Meeting with the design team]]",
  ]),
  note("project", "Meeting with the design team", ["meeting"], [
    "In the design meeting we decided:",
    "",
    "- The shorter home page. The long one lost people half-way.",
    "- The comparison table moves to the pricing page.",
    "",
    "> [!note] Still open",
    "> Which photo to use at the top. Two options come on Thursday.",
    "",
    "Next step is in the [[Launch checklist]].",
  ]),
  note("project", "Ideas for the pricing page", ["pricing"], [
    "- Two plans instead of three",
    "- Show the yearly price next to the monthly one",
    "- Answer the three most common questions under the table",
    "",
    "| Plan | Monthly | Yearly |",
    "| --- | --- | --- |",
    "| Basic | 9 | 90 |",
    "| Team | 19 | 190 |",
    "",
    "The table comes from the [[Meeting with the design team]].",
  ]),
  note("project", "Who does what", ["launch"], [
    "| Part | Who |",
    "| --- | --- |",
    "| Email and announcement | Me |",
    "| Home page | Design team |",
    "| Sign-up form | Engineering |",
    "",
    "Everything that is left is in the [[Launch checklist]].",
  ]),
  note("project", "Questions from customers", ["customers"], [
    "Asked more than once this month:",
    "",
    "1. Can I change plan later?",
    "2. Is there a price for a whole year?",
    "3. Can I take my data out?",
    "",
    "Good ones for the page in [[Ideas for the pricing page]].",
  ]),
];

const PRACTICE: SampleNote = { title: PRACTICE_TITLE, content: PRACTICE_TEXT, tags: [], under: null };
const FIRST_LINK: SampleNote = note(null, "Your first link", [], [
  "You can link to this note from the practice note.",
  "",
  "A link works both ways: at the end of this page, under Links, you see every note that points here.",
]);

/** The two notes made for someone who started empty and opens the practice note: it needs a second note to link to. */
export const PRACTICE_NOTES: SampleNote[] = [PRACTICE, FIRST_LINK];

const CARDS: SampleSet["cards"] = [
  ["How memory works", "What are the three stages of memory?", "Encoding, storage and retrieval"],
  ["How memory works", "When does most forgetting happen?", "In the first day"],
  ["How memory works", "What is retrieval?", "Getting a stored memory back"],
  ["How memory works", "What is encoding?", "Taking something in, so that it can be stored"],
  ["Lecture 3: forgetting curves", "What does the forgetting curve show?", "How quickly a memory fades when nothing is done to keep it"],
  ["Lecture 3: forgetting curves", "Who first measured the forgetting curve?", "Hermann Ebbinghaus, in 1885"],
  ["Lecture 3: forgetting curves", "What is the spacing effect?", "Reviews spread over time work better than the same time in one go"],
  ["Lecture 3: forgetting curves", "What does each review do to the next drop?", "It makes the next drop slower"],
].map(([on, question, answer]) => ({ note: on, question, answer }));

export function sampleSet(area: SampleArea, now: Date): SampleSet {
  /** `days` from today at a local clock time. */
  const at = (days: number, hour: number, minute = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour, minute);
  const endOf = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 23, 59, 59, 999);
  const task = (under: Under, title: string, days: number, minutes: number, priority: TaskPriority, more: Partial<SampleTask> = {}): SampleTask => ({
    title, description: null, due: endOf(days), minutes, priority, status: "todo", under, block: null, ...more,
  });

  const schoolTasks = [
    task("course", "Read chapter 4", 0, 60, "medium", { block: { start: at(0, 14), end: at(0, 15) } }),
    task("course", "Finish the essay outline", 0, 45, "high"),
    task("course", "Write two flashcards from lecture 3", 1, 20, "medium"),
    task("course", "Find two more papers for the essay", 3, 60, "medium"),
    task("course", "Revise for the midterm", 9, 90, "high"),
  ];
  const schoolEvents: SampleEvent[] = [
    { title: "Psychology lecture", description: "Lecture 4", start: at(0, 10), end: at(0, 11, 30), location: "Room B204", under: "course" },
    { title: "Study group", description: null, start: at(1, 16), end: at(1, 17, 30), location: "Library", under: "course" },
    { title: "Essay feedback", description: null, start: at(3, 13), end: at(3, 13, 30), location: null, under: "course" },
  ];
  const workTasks = [
    task("project", "Send the launch email draft", 0, 30, "high"),
    task("project", "Review the pricing page", 1, 45, "high", { status: "in_progress" }),
    task("project", "Test the sign-up form", 2, 60, "medium"),
    task("project", "Write the answers for the pricing page", 3, 45, "medium"),
    task("project", "Choose the photo for the home page", 4, 20, "low"),
    task("project", "Choose the launch date", 0, 15, "medium", { status: "done" }),
  ];
  const workEvents: SampleEvent[] = [
    { title: "Stand-up", description: null, start: at(0, 9, 30), end: at(0, 9, 45), location: null, under: "project" },
    { title: "Pricing page review", description: null, start: at(0, 11), end: at(0, 12), location: "Meeting room 2", under: "project" },
    { title: "Launch call", description: null, start: at(4, 11), end: at(4, 11, 30), location: null, under: "project" },
  ];

  const month = now.getMonth();
  const course: SampleSet["course"] = {
    code: "PSY101",
    title: "Memory and learning",
    term: `${month >= 7 ? "Fall" : month >= 5 ? "Summer" : "Spring"} ${now.getFullYear()}`,
    examTitle: "Midterm exam",
    examWeight: 40,
    exam: endOf(12),
  };
  const project: SampleSet["project"] = { title: "Product launch", category: "Work" };

  if (area === "work") return { course: null, project, notes: [...WORK_NOTES, PRACTICE], tasks: workTasks, events: workEvents, cards: [] };
  if (area === "school") return { course, project: null, notes: [...SCHOOL_NOTES, PRACTICE], tasks: schoolTasks, events: schoolEvents, cards: CARDS };
  return {
    course,
    project,
    notes: [...SCHOOL_NOTES.slice(0, 4), ...WORK_NOTES.slice(0, 3), PRACTICE],
    tasks: [...schoolTasks.slice(0, 4), ...workTasks.slice(0, 4)],
    events: [...schoolEvents, ...workEvents.slice(0, 2)],
    cards: CARDS,
  };
}

/** The welcome card's list of what a set holds, counted from the set itself. */
export function sampleOffer(area: SampleArea, now: Date): string[] {
  const { notes, tasks, events, course, project, cards } = sampleSet(area, now);
  const place = course && project ? "1 course and 1 project" : course ? "1 course with an exam date" : "1 project with a board";
  const offer = [`${notes.length} notes, one to practise in`, `${tasks.length} tasks and ${events.length} events around today`, place];
  return cards.length > 0 ? [...offer, `${cards.length} flashcards ready to review`] : offer;
}

export type SampleCounts = { notes: number; tasks: number; events: number; courses: number; projects: number; cards: number };

/** "6 notes, 5 tasks and 1 course": what is there, without what is not. */
export function sampleWords(counts: SampleCounts): string {
  const names: [number, string][] = [
    [counts.notes, "note"],
    [counts.tasks, "task"],
    [counts.events, "event"],
    [counts.courses, "course"],
    [counts.projects, "project"],
    [counts.cards, "flashcard"],
  ];
  const parts = names.filter(([n]) => n > 0).map(([n, word]) => `${n} ${word}${n === 1 ? "" : "s"}`);
  if (parts.length < 2) return parts[0] ?? "nothing";
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

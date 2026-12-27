/**
 * The first-run guide (ROADMAP item 83) against a real Postgres: starting, the steps read from a person's own rows, and above all that taking the
 * sample data away never takes anything of theirs, or of anyone else.
 */
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getAttachment, putAttachment } from "@/lib/attachment-store";
import { PRACTICE_TITLE, SAMPLE_QUESTIONS } from "@/lib/guide";
import { newestNote } from "@/repositories/guide-repository";
import * as guide from "@/services/guide-service";

const made: string[] = [];
const newUser = async () => {
  const user = await prisma.user.create({ data: { email: `guide-${randomUUID()}@test.local`, passwordHash: "x" } });
  made.push(user.id);
  return user.id;
};
after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});

const NOW = new Date(2026, 11, 27, 9, 0);
const later = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
const tally = async (userId: string) => {
  const where = { userId };
  const [notes, tasks, events, courses, projects, cards, assessments, links, vectors] = await Promise.all([
    prisma.note.count({ where }), prisma.task.count({ where }), prisma.event.count({ where }), prisma.course.count({ where }), prisma.project.count({ where }),
    prisma.flashcard.count({ where }), prisma.assessment.count({ where }), prisma.entityLink.count({ where }), prisma.workspaceEmbedding.count({ where }),
  ]);
  return { notes, tasks, events, courses, projects, cards, assessments, links, vectors };
};
const NOTHING = { notes: 0, tasks: 0, events: 0, courses: 0, projects: 0, cards: 0, assessments: 0, links: 0, vectors: 0 };
const noteNamed = (userId: string, title: string) => prisma.note.findFirstOrThrow({ where: { userId, title } });
const sampleOf = async (userId: string) => (await guide.getGuideState(userId)).sample;
const doneSteps = async (userId: string) => (await guide.getTodayGuide(userId, false, NOW)).steps?.filter((s) => s.done).map((s) => s.id);
const fakeVector = (userId: string, sourceType: string, sourceId: string) =>
  prisma.$executeRaw`INSERT INTO "WorkspaceEmbedding" ("id","userId","sourceType","sourceId","contentChunk","embedding") VALUES (${randomUUID()}, ${userId}, ${sourceType}, ${sourceId}, 'x', ${`[${Array(768).fill(0.1).join(",")}]`}::vector)`;

test("only an account with nothing at all is welcomed, and only until it has chosen", async () => {
  const me = await newUser();
  assert.equal((await guide.getTodayGuide(me, true, NOW)).welcome, true);
  assert.equal((await guide.getTodayGuide(me, false, NOW)).welcome, false);

  const old = await newUser();
  await prisma.note.create({ data: { userId: old, title: "Thrown away", content: "", tags: [], deletedAt: NOW } });
  assert.equal((await guide.getTodayGuide(old, true, NOW)).welcome, false, "someone who emptied their workspace is not new");

  await guide.startGuide(me, "both", false, NOW);
  const today = await guide.getTodayGuide(me, true, NOW);
  assert.equal(today.welcome, false);
  assert.equal(today.steps?.length, 5);
  assert.equal(today.sample, null);
  assert.deepEqual(await tally(me), NOTHING, "starting empty adds nothing");
  assert.equal((await guide.getGuideState(me)).areas, "both");
  assert.equal((await guide.getTodayGuide(old, true, NOW)).steps, null, "an account that never chose sees no steps");
});

for (const [area, words] of [
  ["school", "6 notes, 5 tasks, 3 events, 1 course and 8 flashcards"],
  ["work", "6 notes, 6 tasks, 3 events and 1 project"],
  ["both", "8 notes, 8 tasks, 5 events, 1 course, 1 project and 8 flashcards"],
] as const) {
  test(`the ${area} sample is added whole, says what it is, and goes without a trace`, async () => {
    const me = await newUser();
    const ids = await guide.startGuide(me, area, true, NOW);
    assert.equal((await guide.getTodayGuide(me, false, NOW)).sample?.words, words);
    assert.equal((await guide.getTodayGuide(me, false, NOW)).sample?.edited, 0);
    assert.ok((await prisma.entityLink.count({ where: { userId: me } })) > 0, "its notes are linked");
    assert.equal(await prisma.flashcard.count({ where: { userId: me, noteId: null } }), 0);
    assert.deepEqual(await doneSteps(me), [], "looking around is not doing");
    assert.deepEqual(await guide.getAskIdeas(me, await sampleOf(me)), SAMPLE_QUESTIONS[area]);
    const newest = await prisma.note.findFirstOrThrow({ where: { userId: me }, orderBy: { updatedAt: "desc" } });
    assert.equal(newest.title, PRACTICE_TITLE);
    await fakeVector(me, "note", ids.at(-1) as string);

    const result = await guide.removeSample(me, true, NOW);
    assert.equal(result.removed, words);
    assert.equal(result.kept, 0);
    assert.deepEqual(await tally(me), NOTHING);
    assert.equal(await sampleOf(me), null);
    assert.equal((await guide.getTodayGuide(me, true, NOW)).welcome, false, "and the welcome does not come back");
  });
}

test("adding twice, even at the same moment, adds one set", async () => {
  const me = await newUser();
  const [a, b] = await Promise.all([guide.addSample(me, "school", NOW), guide.addSample(me, "school", NOW)]);
  assert.equal([a, b].filter((ids) => ids.length === 0).length, 1);
  assert.equal((await tally(me)).notes, 6);
  assert.deepEqual(await guide.addSample(me, "work", NOW), []);
  assert.equal((await tally(me)).projects, 0);
});

test("removing the sample leaves everything the person made, also where it touches the sample", async () => {
  const me = await newUser();
  await guide.startGuide(me, "school", true, NOW);
  const memory = await noteNamed(me, "How memory works");
  const course = await prisma.course.findFirstOrThrow({ where: { userId: me } });
  const mine = await prisma.note.create({ data: { userId: me, title: "Mine", content: "See [[How memory works]]", tags: [] } });
  await prisma.entityLink.create({ data: { userId: me, sourceType: "note", sourceId: mine.id, targetType: "note", targetId: memory.id } });
  const card = await prisma.flashcard.create({ data: { userId: me, noteId: memory.id, question: "My question", answer: "My answer" } });
  const task = await prisma.task.create({ data: { userId: me, title: "My task", noteId: memory.id, tags: [] } });

  await guide.removeSample(me, false, NOW);
  assert.equal((await prisma.note.findUniqueOrThrow({ where: { id: mine.id } })).content, "See [[How memory works]]");
  assert.deepEqual(await prisma.flashcard.findMany({ where: { userId: me }, select: { id: true, noteId: true } }), [{ id: card.id, noteId: null }]);
  assert.equal((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).noteId, null);
  assert.equal(await prisma.course.findUnique({ where: { id: course.id } }), null);
  assert.equal(await prisma.entityLink.count({ where: { userId: me } }), 0);
});

test("a sample course or project that holds something of the person's stays, whatever they answer", async () => {
  const me = await newUser();
  await guide.startGuide(me, "both", true, NOW);
  const course = await prisma.course.findFirstOrThrow({ where: { userId: me } });
  const project = await prisma.project.findFirstOrThrow({ where: { userId: me } });
  const quiz = await prisma.assessment.create({ data: { userId: me, courseId: course.id, title: "My quiz", weight: 10 } });
  await prisma.task.create({ data: { userId: me, title: "Mine", projectId: project.id, status: "done", tags: [] } });

  const result = await guide.removeSample(me, false, NOW);
  assert.equal(result.kept, 2);
  assert.deepEqual((await prisma.assessment.findMany({ where: { userId: me } })).map((a) => a.id), [quiz.id], "the sample exam goes, theirs stays");
  assert.equal((await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).progress, 100, "progress is worked out again without the sample tasks");
  assert.equal((await tally(me)).tasks, 1);
});

test("edited sample rows are counted, kept when asked and removed when not", async () => {
  const change = async (me: string) => {
    await guide.startGuide(me, "school", true, NOW);
    await prisma.note.update({ where: { id: (await noteNamed(me, "How memory works")).id }, data: { content: "My own words" } });
    const task = await prisma.task.findFirstOrThrow({ where: { userId: me, title: "Read chapter 4" } });
    await prisma.taskChecklistItem.create({ data: { userId: me, taskId: task.id, title: "Section 1", position: 0 } });
    // Finishing a task, or a review moving a card, is using the sample, not writing in it.
    await prisma.task.updateMany({ where: { userId: me, title: "Finish the essay outline" }, data: { status: "done" } });
    await prisma.flashcard.updateMany({ where: { userId: me }, data: { dueAt: later(3), repetitions: 1 } });
    assert.equal((await guide.getTodayGuide(me, false, NOW)).sample?.edited, 2);
  };
  const keep = await newUser();
  await change(keep);
  assert.equal((await guide.removeSample(keep, true, NOW)).kept, 2);
  assert.deepEqual((await prisma.note.findMany({ where: { userId: keep } })).map((n) => [n.content, n.courseId]), [["My own words", null]]);
  assert.deepEqual((await prisma.task.findMany({ where: { userId: keep } })).map((t) => t.title), ["Read chapter 4"]);
  assert.equal((await guide.getTodayGuide(keep, false, NOW)).sampleIds.size, 0, "what stayed is theirs now, with no mark");

  const drop = await newUser();
  await change(drop);
  assert.equal((await guide.removeSample(drop, false, NOW)).kept, 0);
  assert.deepEqual(await tally(drop), NOTHING);
});

test("the exercise is not an edit of the practice note; other words are", async () => {
  const me = await newUser();
  await guide.startGuide(me, "school", true, NOW);
  const practice = await noteNamed(me, PRACTICE_TITLE);
  const solved = practice.content.replace("- [ ]", "- [x]").replace("b^2$$", () => "b^2}$$") + "[[Essay outline]]";
  await prisma.note.update({ where: { id: practice.id }, data: { content: solved } });
  assert.equal((await guide.getTodayGuide(me, false, NOW)).sample?.edited, 0);
  assert.deepEqual(await doneSteps(me), ["practice"]);
  await prisma.note.update({ where: { id: practice.id }, data: { content: `${solved}\n\nShopping: milk` } });
  assert.equal((await guide.getTodayGuide(me, false, NOW)).sample?.edited, 1);
});

test("a file attached to a sample note makes it edited, and goes from the disk with the note", async () => {
  const me = await newUser();
  await guide.startGuide(me, "school", true, NOW);
  const note = await noteNamed(me, "Working memory");
  const key = await putAttachment(Buffer.from("hello"), "text/plain");
  await prisma.attachment.create({ data: { userId: me, noteId: note.id, filename: "a.txt", mimeType: "text/plain", byteSize: 5, storageKey: key } });
  assert.equal((await guide.getTodayGuide(me, false, NOW)).sample?.edited, 1);
  assert.ok(await getAttachment(key));
  await guide.removeSample(me, false, NOW);
  assert.equal(await getAttachment(key).catch(() => null), null);
});

test("a sample note paired with a file in a sync folder goes to the trash, so the next sync does not bring it back", async () => {
  const me = await newUser();
  await guide.startGuide(me, "school", true, NOW);
  const note = await noteNamed(me, "Working memory");
  await prisma.noteSync.create({ data: { userId: me, noteId: note.id, path: "Working memory.md", state: "x" } });
  await guide.removeSample(me, false, NOW);
  assert.notEqual((await prisma.note.findUniqueOrThrow({ where: { id: note.id } })).deletedAt, null);
  assert.equal(await prisma.note.count({ where: { userId: me } }), 1);
});

test("steps come from the person's own rows, and stay done when the sample goes", async () => {
  const me = await newUser();
  await guide.startGuide(me, "school", true, NOW);
  await prisma.cardReview.create({ data: { userId: me, grade: "good" } });
  await prisma.task.create({ data: { userId: me, title: "Undated", tags: [] } });
  assert.deepEqual(await doneSteps(me), ["card"], "a task needs a date");
  await prisma.task.create({ data: { userId: me, title: "Dated", dueDate: NOW, tags: [] } });
  await prisma.note.create({ data: { userId: me, title: "Mine", content: "", tags: [] } });
  const talk = await prisma.conversation.create({ data: { userId: me, title: "Hi" } });
  await prisma.message.create({ data: { userId: me, conversationId: talk.id, role: "assistant", content: "Hello" } });
  assert.deepEqual(await doneSteps(me), ["note", "task", "card"], "an answer is not a question");
  await prisma.message.create({ data: { userId: me, conversationId: talk.id, role: "user", content: "Hello?" } });
  const practice = await noteNamed(me, PRACTICE_TITLE);
  await prisma.note.update({ where: { id: practice.id }, data: { content: practice.content.replace("- [ ]", "- [x]").replace("b^2$$", () => "b^2}$$") + "[[Mine]]" } });
  assert.equal((await doneSteps(me))?.length, 5);
  await guide.removeSample(me, false, NOW);
  assert.equal((await doneSteps(me))?.length, 5, "the practice note is gone, the step is not undone");
});

test("for Work the fourth step is a planned task: a sample one counts once the person plans it", async () => {
  const me = await newUser();
  await guide.startGuide(me, "work", true, NOW);
  assert.deepEqual(await doneSteps(me), []);
  await prisma.task.updateMany({ where: { userId: me, title: "Test the sign-up form" }, data: { scheduledStart: NOW, scheduledEnd: NOW } });
  assert.deepEqual(await doneSteps(me), ["plan"]);
});

test("hiding keeps what was done, and showing again brings it back", async () => {
  const me = await newUser();
  await guide.startGuide(me, "school", false, NOW);
  const note = await prisma.note.create({ data: { userId: me, title: "Mine", content: "", tags: [] } });
  await guide.setGuideHidden(me, true);
  assert.equal((await guide.getTodayGuide(me, false, NOW)).steps, null);
  await prisma.note.delete({ where: { id: note.id } });
  await guide.setGuideHidden(me, false);
  assert.deepEqual(await doneSteps(me), ["note"]);
});

test("started empty, the practice note is made once with a note to link to, and joins the sample if that is added", async () => {
  const me = await newUser();
  await guide.startGuide(me, "school", false, NOW);
  assert.deepEqual(await guide.getAskIdeas(me, await sampleOf(me)), []);
  const [a, b] = await Promise.all([guide.openPractice(me, NOW), guide.openPractice(me, NOW)]);
  assert.equal(a.noteId, b.noteId);
  assert.deepEqual((await prisma.note.findMany({ where: { userId: me }, orderBy: { title: "asc" } })).map((n) => n.title), [PRACTICE_TITLE, "Your first link"]);
  assert.equal((await noteNamed(me, PRACTICE_TITLE)).id, a.noteId);
  const view = (await guide.getTodayGuide(me, false, later(60))).sample;
  assert.deepEqual([view?.words, view?.area, view?.ask], ["2 practice notes", null, false]);
  assert.deepEqual(await guide.getAskIdeas(me, await sampleOf(me)), ["What is in my notes so far?"]);

  await guide.addSample(me, "school", NOW);
  assert.equal(await prisma.note.count({ where: { userId: me, title: PRACTICE_TITLE } }), 1);
  assert.equal((await guide.openPractice(me, NOW)).noteId, a.noteId);
  await guide.removeSample(me, false, NOW);
  assert.deepEqual(await tally(me), NOTHING);
});

test("a practice note in the trash is not opened: a new one is made", async () => {
  const me = await newUser();
  const first = await guide.openPractice(me, NOW);
  await prisma.note.update({ where: { id: first.noteId }, data: { deletedAt: NOW } });
  const second = await guide.openPractice(me, NOW);
  assert.notEqual(second.noteId, first.noteId);
  assert.equal(await prisma.note.count({ where: { userId: me, deletedAt: null } }), 2, "the second note was still there");
});

test("a sample title the person already uses gets a suffix, and the sample's links follow it", async () => {
  const me = await newUser();
  const mine = await prisma.note.create({ data: { userId: me, title: "how memory works", content: "mine", tags: [] } });
  await guide.addSample(me, "school", NOW);
  const twin = await noteNamed(me, "How memory works (sample)");
  assert.match((await noteNamed(me, "Working memory")).content, /\[\[How memory works \(sample\)\]\]/);
  assert.ok(await prisma.entityLink.findFirst({ where: { userId: me, targetId: twin.id } }));
  assert.equal(await prisma.entityLink.findFirst({ where: { userId: me, targetId: mine.id } }), null);
  assert.equal(await prisma.flashcard.count({ where: { userId: me, noteId: twin.id } }), 4);
  await guide.removeSample(me, false, NOW);
  assert.deepEqual((await prisma.note.findMany({ where: { userId: me } })).map((n) => n.id), [mine.id]);
});

test("Today asks after two weeks, until it is kept", async () => {
  const me = await newUser();
  await guide.startGuide(me, "school", true, NOW);
  assert.equal((await guide.getTodayGuide(me, false, later(13))).sample?.ask, false);
  assert.equal((await guide.getTodayGuide(me, false, later(15))).sample?.ask, true);
  await guide.keepSample(me);
  assert.equal((await guide.getTodayGuide(me, false, later(15))).sample?.ask, false);
  assert.equal((await tally(me)).notes, 6);
});

test("another account is never read or changed, even when its ids are in the stored record", async () => {
  const me = await newUser();
  const other = await newUser();
  await guide.startGuide(me, "school", true, NOW);
  await guide.startGuide(other, "both", true, NOW);
  const before = await tally(other);
  // A record that names someone else's rows: only a broken database could hold it, and it must still do nothing to them.
  const theirs = (await prisma.userProfile.findUniqueOrThrow({ where: { userId: other } })).sampleData;
  await prisma.userProfile.update({ where: { userId: me }, data: { sampleData: theirs as object } });
  assert.equal((await guide.getTodayGuide(me, false, NOW)).sample, null);
  await guide.removeSample(me, false, NOW);
  assert.deepEqual(await tally(other), before);
  assert.equal((await tally(me)).notes, 6);
});

test("a stored record that cannot be read breaks nothing", async () => {
  const me = await newUser();
  await prisma.userProfile.create({ data: { userId: me, guide: "x", sampleData: { items: 3 } } });
  const today = await guide.getTodayGuide(me, true, NOW);
  assert.deepEqual([today.welcome, today.steps, today.sample], [false, null, null]);
  assert.deepEqual(await guide.removeSample(me, true, NOW), { removed: "nothing", kept: 0 });
});

test("vectors of rows deleted while they were being indexed do not stay", async () => {
  const me = await newUser();
  const ids = await guide.addSample(me, "school", NOW);
  await guide.removeSample(me, false, NOW);
  await fakeVector(me, "note", ids[0]);
  const { dropStrayVectors } = await import("@/repositories/guide-repository");
  await dropStrayVectors(me, ids);
  assert.equal((await tally(me)).vectors, 0);
});

test("the one edited row is named, and with two none is", async () => {
  const me = await newUser();
  await guide.addSample(me, "work", NOW);
  const view = async () => (await guide.getTodayGuide(me, false, NOW)).sample;
  assert.equal((await view())?.editedOne, null);
  await prisma.note.updateMany({ where: { userId: me, title: "Launch checklist" }, data: { content: "Mine" } });
  assert.deepEqual((await view())?.editedOne, { kind: "note", title: "Launch checklist" });
  const task = await prisma.task.findFirstOrThrow({ where: { userId: me } });
  await prisma.task.update({ where: { id: task.id }, data: { title: "Mine too" } });
  assert.equal((await view())?.editedOne, null);
});

test("a first card goes on the caller's newest note that can be read", async () => {
  const [me, other] = [await newUser(), await newUser()];
  await prisma.note.create({ data: { userId: other, title: "Not mine", content: "", tags: [], updatedAt: later(9) } });
  assert.equal(await newestNote(me), null);
  const open = await prisma.note.create({ data: { userId: me, title: "Open", content: "", tags: [], updatedAt: later(1) } });
  await prisma.note.create({ data: { userId: me, title: "Locked", content: "", tags: [], locked: true, updatedAt: later(2) } });
  await prisma.note.create({ data: { userId: me, title: "Thrown away", content: "", tags: [], deletedAt: NOW, updatedAt: later(3) } });
  assert.deepEqual(await newestNote(me), { id: open.id, title: "Open" });
});

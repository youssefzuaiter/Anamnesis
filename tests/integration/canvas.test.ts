/**
 * Canvas (ROADMAP item 65) against a real Postgres. What must NOT happen: another account's board read, changed or deleted;
 * another account's note, task or image put on a board; a board changing the note, task or image it shows; a locked note's
 * text read; a trashed note shown as if it were live; a card or line past the caps; forged keys accepted.
 */
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/api-response";
import * as canvas from "@/services/canvas-service";
import { addNoteCards } from "@/repositories/canvas-repository";
import * as collections from "@/services/collection-service";
import * as props from "@/services/note-property-service";
import { createNote, deleteNote } from "@/services/note-service";
import { MAX_CANVASES, MAX_CARDS, MAX_LINES, MAX_X, MAX_Y, CARD_W, cardHeight } from "@/lib/canvas";

const made: string[] = [];
const newUser = async () => {
  const user = await prisma.user.create({ data: { email: `canvas-${randomUUID()}@test.local`, passwordHash: "x" } });
  made.push(user.id);
  return user.id;
};
after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});

const input = (title: string, content = "text") => ({ title, content, tags: [], isFavorite: false, projectId: null, courseId: null });
const refuses = async (promise: Promise<unknown>, code: string) => assert.rejects(promise, (e) => e instanceof AppError && e.code === code, `expected ${code}`);
const task = (userId: string, title: string, extra: Record<string, unknown> = {}) => prisma.task.create({ data: { userId, title, ...extra } });
async function image(userId: string, noteId: string, mimeType = "image/png") {
  return prisma.attachment.create({ data: { userId, noteId, filename: `${randomUUID()}.png`, mimeType, byteSize: 10, storageKey: randomUUID() } });
}

async function setup() {
  const u = await newUser();
  const { id } = await canvas.createCanvas(u, "Midterm map");
  return { u, id };
}
const cardByTitle = (v: Awaited<ReturnType<typeof canvas.getCanvas>>, title: string) => v.cards.find((c) => c.title === title)!;

test("a board has a name, and each account sees only its own boards", async () => {
  const a = await setup();
  const b = await setup();
  assert.deepEqual((await canvas.listCanvases(a.u)).map((c) => c.name), ["Midterm map"]);
  assert.deepEqual((await canvas.listCanvases(b.u)).map((c) => c.id), [b.id]);
  await refuses(canvas.createCanvas(a.u, ""), "VALIDATION_ERROR");
  await refuses(canvas.createCanvas(a.u, "x".repeat(61)), "VALIDATION_ERROR");
  await refuses(canvas.createCanvas(a.u, { name: "x" }), "VALIDATION_ERROR");
});

test("another account's board is the same answer as a missing one, for every action", async () => {
  const a = await setup();
  const b = await setup();
  const note = await createNote(b.u, input("Mine"));
  await canvas.addCard(b.u, b.id, { kind: "note", refId: note.id });
  const cardId = (await canvas.getCanvas(b.u, b.id)).cards[0].id;
  const other = (await canvas.addCard(b.u, b.id, { kind: "text", text: "second" })).cards[1].id;
  const calls: (() => Promise<unknown>)[] = [
    () => canvas.getCanvas(a.u, b.id),
    () => canvas.renameCanvas(a.u, b.id, "Stolen"),
    () => canvas.deleteCanvas(a.u, b.id),
    () => canvas.addCard(a.u, b.id, { kind: "text", text: "hi" }),
    () => canvas.moveCard(a.u, b.id, cardId, 5, 5),
    () => canvas.setGroup(a.u, b.id, cardId, "exam"),
    () => canvas.setColor(a.u, b.id, cardId, "red"),
    () => canvas.setText(a.u, b.id, other, "x"),
    () => canvas.removeCard(a.u, b.id, cardId),
    () => canvas.addLine(a.u, b.id, cardId, other),
    () => canvas.sources(a.u, b.id, ""),
    () => canvas.linkedNotes(a.u, b.id, cardId),
    () => canvas.addLinkedNotes(a.u, b.id, cardId),
    () => canvas.getCanvas(a.u, "no-such-board"),
    () => canvas.getCanvas(a.u, { id: b.id }),
  ];
  for (const call of calls) await refuses(call(), "RESOURCE_NOT_FOUND");
  const still = await canvas.getCanvas(b.u, b.id);
  assert.equal(still.name, "Midterm map");
  assert.equal(still.cards.length, 2);
});

test("a card's own account cannot put another account's note, task or image on its board", async () => {
  const a = await setup();
  const b = await newUser();
  const note = await createNote(b, input("Theirs"));
  const t = await task(b, "Their task");
  const img = await image(b, note.id);
  for (const kind of ["note", "task", "image"] as const) {
    const refId = kind === "note" ? note.id : kind === "task" ? t.id : img.id;
    await refuses(canvas.addCard(a.u, a.id, { kind, refId }), "RESOURCE_NOT_FOUND");
  }
  await refuses(canvas.addCard(a.u, a.id, { kind: "note", refId: randomUUID() }), "RESOURCE_NOT_FOUND");
  assert.equal((await canvas.getCanvas(a.u, a.id)).cards.length, 0);
});

test("a trashed note, a trashed task and a file that is not an image cannot be added", async () => {
  const { u, id } = await setup();
  const note = await createNote(u, input("Gone soon"));
  await deleteNote(u, note.id);
  await refuses(canvas.addCard(u, id, { kind: "note", refId: note.id }), "RESOURCE_NOT_FOUND");
  const t = await task(u, "Trashed", { deletedAt: new Date() });
  await refuses(canvas.addCard(u, id, { kind: "task", refId: t.id }), "RESOURCE_NOT_FOUND");
  const live = await createNote(u, input("Holder"));
  const pdf = await image(u, live.id, "application/pdf");
  await refuses(canvas.addCard(u, id, { kind: "image", refId: pdf.id }), "RESOURCE_NOT_FOUND");
  assert.equal((await canvas.getCanvas(u, id)).cards.length, 0);
});

test("forged keys, unknown kinds and badly shaped cards are refused and write nothing", async () => {
  const { u, id } = await setup();
  const note = await createNote(u, input("Real"));
  const forged: unknown[] = [
    { kind: "note", refId: note.id, userId: "someone-else" },
    { kind: "note", refId: note.id, x: 5 },
    { kind: "note", refId: note.id, canvasId: randomUUID() },
    { kind: "note", refId: note.id, text: "x" },
    { kind: "text", text: "hi", refId: note.id },
    { kind: "text", text: "" },
    { kind: "text", text: "x".repeat(501) },
    { kind: "event", refId: note.id },
    { kind: "__proto__", refId: note.id },
    { kind: "note", refId: "not-a-uuid" },
    null,
    "note",
    [],
  ];
  for (const raw of forged) await refuses(canvas.addCard(u, id, raw), "VALIDATION_ERROR");
  assert.equal((await canvas.getCanvas(u, id)).cards.length, 0);
});

test("a card shows the note's current title and excerpt; the board holds no copy", async () => {
  const { u, id } = await setup();
  const note = await createNote(u, input("First name", "## Heading\nSome **bold** text with [[Another]] link"));
  const v = await canvas.addCard(u, id, { kind: "note", refId: note.id });
  assert.equal(v.cards[0].title, "First name");
  assert.equal(v.cards[0].excerpt, "Heading Some bold text with Another link");
  assert.equal(v.cards[0].href, `/notes/${note.id}`);
  await prisma.note.update({ where: { id: note.id }, data: { title: "Renamed" } });
  assert.equal((await canvas.getCanvas(u, id)).cards[0].title, "Renamed");
  const row = await prisma.canvasCard.findFirst({ where: { canvasId: id } });
  assert.equal(row?.text, null);
  assert.equal(row?.refId, note.id);
});

test("a locked note is shown by its title only, and its text is never read", async () => {
  const { u, id } = await setup();
  const note = await createNote(u, input("Diary", "secret words"));
  await prisma.note.update({ where: { id: note.id }, data: { locked: true, content: "nxl1:ciphertext" } });
  const v = await canvas.addCard(u, id, { kind: "note", refId: note.id });
  assert.equal(v.cards[0].state, "locked");
  assert.equal(v.cards[0].excerpt, null);
  assert.equal(v.cards[0].title, "Diary");
  assert.ok(!JSON.stringify(v).includes("ciphertext"));
});

test("a note put in the trash shows as gone, and comes back with the note", async () => {
  const { u, id } = await setup();
  const note = await createNote(u, input("Temporary"));
  await canvas.addCard(u, id, { kind: "note", refId: note.id });
  await deleteNote(u, note.id);
  const gone = (await canvas.getCanvas(u, id)).cards[0];
  assert.equal(gone.state, "gone");
  assert.equal(gone.href, null);
  assert.ok(!gone.title.includes("Temporary"));
  await prisma.note.update({ where: { id: note.id }, data: { deletedAt: null } });
  assert.equal((await canvas.getCanvas(u, id)).cards[0].state, "ok");
});

test("a task card shows its status and due date and is never changed by the board", async () => {
  const { u, id } = await setup();
  const t = await task(u, "Redo problem set 3", { dueDate: new Date("2026-11-12T20:59:59Z"), status: "done" });
  const v = await canvas.addCard(u, id, { kind: "task", refId: t.id });
  assert.equal(v.cards[0].done, true);
  assert.equal(v.cards[0].due, "2026-11-12");
  await canvas.removeCard(u, id, v.cards[0].id);
  const after = await prisma.task.findUniqueOrThrow({ where: { id: t.id } });
  assert.equal(after.deletedAt, null);
  assert.equal(after.title, "Redo problem set 3");
});

test("an image card points at the account's own image and is served by the attachment route", async () => {
  const { u, id } = await setup();
  const note = await createNote(u, input("Lecture"));
  const img = await image(u, note.id);
  const v = await canvas.addCard(u, id, { kind: "image", refId: img.id });
  assert.equal(v.cards[0].imageUrl, `/api/attachments/${img.id}`);
  await prisma.attachment.delete({ where: { id: img.id } });
  assert.equal((await canvas.getCanvas(u, id)).cards[0].state, "gone");
});

test("a thing can be on a board once; a text card can repeat", async () => {
  const { u, id } = await setup();
  const note = await createNote(u, input("Once"));
  await canvas.addCard(u, id, { kind: "note", refId: note.id });
  await refuses(canvas.addCard(u, id, { kind: "note", refId: note.id }), "VALIDATION_ERROR");
  await canvas.addCard(u, id, { kind: "text", text: "same" });
  await canvas.addCard(u, id, { kind: "text", text: "same" });
  assert.equal((await canvas.getCanvas(u, id)).cards.length, 3);
  // The same note on another board is fine.
  const other = await canvas.createCanvas(u, "Second");
  await canvas.addCard(u, other.id, { kind: "note", refId: note.id });
});

test("new cards land on separate places", async () => {
  const { u, id } = await setup();
  let v = await canvas.getCanvas(u, id);
  for (let i = 0; i < 12; i += 1) v = await canvas.addCard(u, id, { kind: "text", text: `t${i}` });
  assert.equal(new Set(v.cards.map((c) => `${c.x},${c.y}`)).size, 12);
});

test("moving a card keeps it on the board, in whole numbers, and refuses nonsense", async () => {
  const { u, id } = await setup();
  const v = await canvas.addCard(u, id, { kind: "text", text: "move me" });
  const card = v.cards[0].id;
  await canvas.moveCard(u, id, card, 300.4, 200.6);
  let now = (await canvas.getCanvas(u, id)).cards[0];
  assert.deepEqual([now.x, now.y], [300, 201]);
  await canvas.moveCard(u, id, card, 99999, -50);
  now = (await canvas.getCanvas(u, id)).cards[0];
  assert.deepEqual([now.x, now.y], [MAX_X - CARD_W, 0]);
  await canvas.moveCard(u, id, card, 0, 99999);
  assert.equal((await canvas.getCanvas(u, id)).cards[0].y, MAX_Y - cardHeight("text"));
  for (const bad of [Number.NaN, Infinity, "5", null, undefined, {}]) await refuses(canvas.moveCard(u, id, card, bad, 5), "VALIDATION_ERROR");
  await refuses(canvas.moveCard(u, id, randomUUID(), 5, 5), "RESOURCE_NOT_FOUND");
});

test("a card cannot be moved through a different board of the same account", async () => {
  const { u, id } = await setup();
  const other = await canvas.createCanvas(u, "Other");
  const v = await canvas.addCard(u, id, { kind: "text", text: "here" });
  await refuses(canvas.moveCard(u, other.id, v.cards[0].id, 5, 5), "RESOURCE_NOT_FOUND");
  await refuses(canvas.removeCard(u, other.id, v.cards[0].id), "RESOURCE_NOT_FOUND");
  await refuses(canvas.setGroup(u, other.id, v.cards[0].id, "exam"), "RESOURCE_NOT_FOUND");
  await refuses(canvas.setColor(u, other.id, v.cards[0].id, "red"), "RESOURCE_NOT_FOUND");
});

test("a group is one of three words or none", async () => {
  const { u, id } = await setup();
  const card = (await canvas.addCard(u, id, { kind: "text", text: "g" })).cards[0].id;
  assert.equal((await canvas.setGroup(u, id, card, "exam")).cards[0].group, "exam");
  assert.equal((await canvas.setGroup(u, id, card, "none")).cards[0].group, null);
  for (const bad of ["red", "Exam", 5, {}, "__proto__"]) await refuses(canvas.setGroup(u, id, card, bad), "VALIDATION_ERROR");
});

test("a card's colour is one of six names or none, and is shown with the card", async () => {
  const { u, id } = await setup();
  const card = (await canvas.addCard(u, id, { kind: "text", text: "c" })).cards[0].id;
  assert.equal((await canvas.getCanvas(u, id)).cards[0].color, null);
  assert.equal((await canvas.setColor(u, id, card, "plum")).cards[0].color, "plum");
  assert.equal((await canvas.setColor(u, id, card, "none")).cards[0].color, null);
  assert.equal((await canvas.setColor(u, id, card, null)).cards[0].color, null);
  for (const bad of ["pink", "Plum", "", 5, {}, "__proto__", "gray "]) await refuses(canvas.setColor(u, id, card, bad), "VALIDATION_ERROR");
  assert.equal((await canvas.getCanvas(u, id)).cards[0].color, null, "a refusal changes nothing");
});

test("only a text card's words can be edited, and they are checked like a new text card", async () => {
  const { u, id } = await setup();
  const note = await createNote(u, input("A note"));
  const v = await canvas.addCard(u, id, { kind: "note", refId: note.id });
  await canvas.addCard(u, id, { kind: "text", text: "old" });
  const text = (await canvas.getCanvas(u, id)).cards.find((c) => c.kind === "text")!;
  assert.equal(cardByTitle(await canvas.setText(u, id, text.id, "  new words "), "new words").kind, "text");
  await refuses(canvas.setText(u, id, text.id, ""), "VALIDATION_ERROR");
  await refuses(canvas.setText(u, id, text.id, "x".repeat(501)), "VALIDATION_ERROR");
  await refuses(canvas.setText(u, id, v.cards[0].id, "overwrite a note card"), "RESOURCE_NOT_FOUND");
  assert.equal((await canvas.getCanvas(u, id)).cards.find((c) => c.kind === "note")?.title, "A note");
});

test("two cards are joined once, whichever end is drawn first, never to themselves", async () => {
  const { u, id } = await setup();
  await canvas.addCard(u, id, { kind: "text", text: "one" });
  const v = await canvas.addCard(u, id, { kind: "text", text: "two" });
  const [a, b] = v.cards.map((c) => c.id);
  const joined = await canvas.addLine(u, id, a, b, "needs");
  assert.equal(joined.lines.length, 1);
  assert.equal(joined.lines[0].label, "needs");
  await refuses(canvas.addLine(u, id, b, a), "VALIDATION_ERROR");
  await refuses(canvas.addLine(u, id, a, b), "VALIDATION_ERROR");
  await refuses(canvas.addLine(u, id, a, a), "VALIDATION_ERROR");
  await refuses(canvas.addLine(u, id, a, randomUUID()), "RESOURCE_NOT_FOUND");
  assert.equal((await canvas.getCanvas(u, id)).lines.length, 1);
});

test("a line's two cards must be on the same board, and be the caller's", async () => {
  const x = await setup();
  const y = await setup();
  const mine = (await canvas.addCard(x.u, x.id, { kind: "text", text: "mine" })).cards[0].id;
  const theirs = (await canvas.addCard(y.u, y.id, { kind: "text", text: "theirs" })).cards[0].id;
  await refuses(canvas.addLine(x.u, x.id, mine, theirs), "RESOURCE_NOT_FOUND");
  const second = await canvas.createCanvas(x.u, "Second");
  const elsewhere = (await canvas.addCard(x.u, second.id, { kind: "text", text: "elsewhere" })).cards[0].id;
  await refuses(canvas.addLine(x.u, x.id, mine, elsewhere), "RESOURCE_NOT_FOUND");
  assert.equal((await canvas.getCanvas(x.u, x.id)).lines.length, 0);
});

test("a line label is at most 24 characters and can be changed, cleared and removed with its line", async () => {
  const { u, id } = await setup();
  await canvas.addCard(u, id, { kind: "text", text: "one" });
  const v = await canvas.addCard(u, id, { kind: "text", text: "two" });
  const joined = await canvas.addLine(u, id, v.cards[0].id, v.cards[1].id);
  const line = joined.lines[0].id;
  assert.equal(joined.lines[0].label, "");
  assert.equal((await canvas.setLineLabel(u, id, line, " feeds ")).lines[0].label, "feeds");
  assert.equal((await canvas.setLineLabel(u, id, line, "")).lines[0].label, "");
  await refuses(canvas.setLineLabel(u, id, line, "x".repeat(25)), "VALIDATION_ERROR");
  await refuses(canvas.setLineLabel(u, id, line, "a\nb"), "VALIDATION_ERROR");
  await refuses(canvas.addLine(u, id, v.cards[0].id, v.cards[1].id, "y".repeat(25)), "VALIDATION_ERROR");
  await refuses(canvas.setLineLabel(u, id, randomUUID(), "x"), "RESOURCE_NOT_FOUND");
  assert.equal((await canvas.removeLine(u, id, line)).lines.length, 0);
  await refuses(canvas.removeLine(u, id, line), "RESOURCE_NOT_FOUND");
});

test("another account cannot relabel or remove my line", async () => {
  const x = await setup();
  const y = await setup();
  await canvas.addCard(x.u, x.id, { kind: "text", text: "one" });
  const v = await canvas.addCard(x.u, x.id, { kind: "text", text: "two" });
  const line = (await canvas.addLine(x.u, x.id, v.cards[0].id, v.cards[1].id, "mine")).lines[0].id;
  await refuses(canvas.setLineLabel(y.u, y.id, line, "hijack"), "RESOURCE_NOT_FOUND");
  await refuses(canvas.removeLine(y.u, y.id, line), "RESOURCE_NOT_FOUND");
  await refuses(canvas.setLineLabel(y.u, x.id, line, "hijack"), "RESOURCE_NOT_FOUND");
  assert.equal((await canvas.getCanvas(x.u, x.id)).lines[0].label, "mine");
});

test("removing a card removes only its lines and never what it points at", async () => {
  const { u, id } = await setup();
  const note = await createNote(u, input("Keep me"));
  await canvas.addCard(u, id, { kind: "note", refId: note.id });
  await canvas.addCard(u, id, { kind: "text", text: "side" });
  const v = await canvas.addCard(u, id, { kind: "text", text: "other side" });
  const [n, s, o] = v.cards.map((c) => c.id);
  await canvas.addLine(u, id, n, s);
  await canvas.addLine(u, id, s, o);
  const left = await canvas.removeCard(u, id, s);
  assert.equal(left.cards.length, 2);
  assert.equal(left.lines.length, 0);
  assert.equal((await prisma.note.findUniqueOrThrow({ where: { id: note.id } })).deletedAt, null);
});

test("deleting a board removes its cards and lines and nothing else", async () => {
  const x = await setup();
  const y = await setup();
  const note = await createNote(x.u, input("Stay"));
  await canvas.addCard(x.u, x.id, { kind: "note", refId: note.id });
  await canvas.addCard(y.u, y.id, { kind: "text", text: "other account" });
  await canvas.deleteCanvas(x.u, x.id);
  assert.equal(await prisma.canvasCard.count({ where: { canvasId: x.id } }), 0);
  assert.equal(await prisma.canvasLine.count({ where: { canvasId: x.id } }), 0);
  assert.equal(await prisma.canvasCard.count({ where: { canvasId: y.id } }), 1);
  assert.equal((await prisma.note.findUniqueOrThrow({ where: { id: note.id } })).deletedAt, null);
  await refuses(canvas.deleteCanvas(x.u, x.id), "RESOURCE_NOT_FOUND");
});

test("a board holds at most 100 cards and 300 lines, and an account at most 20 boards", async () => {
  const { u, id } = await setup();
  const rows = Array.from({ length: MAX_CARDS }, (_, i) => ({ userId: u, canvasId: id, kind: "text", text: `c${i}`, x: i, y: 0 }));
  await prisma.canvasCard.createMany({ data: rows });
  await refuses(canvas.addCard(u, id, { kind: "text", text: "one too many" }), "VALIDATION_ERROR");
  const cards = await prisma.canvasCard.findMany({ where: { canvasId: id }, select: { id: true } });
  const ids = cards.map((c) => c.id).sort();
  const pairs: { userId: string; canvasId: string; fromId: string; toId: string }[] = [];
  for (let i = 0; i < ids.length && pairs.length < MAX_LINES; i += 1) for (let j = i + 1; j < ids.length && pairs.length < MAX_LINES; j += 1) pairs.push({ userId: u, canvasId: id, fromId: ids[i], toId: ids[j] });
  await prisma.canvasLine.createMany({ data: pairs });
  await refuses(canvas.addLine(u, id, ids[98], ids[99]), "VALIDATION_ERROR");
  const q = await newUser();
  for (let i = 0; i < MAX_CANVASES; i += 1) await canvas.createCanvas(q, `b${i}`);
  await refuses(canvas.createCanvas(q, "one too many"), "VALIDATION_ERROR");
});

test("the add panel offers the caller's own notes, tasks and images that are not on the board, and filters by what is typed", async () => {
  const x = await setup();
  const y = await newUser();
  const n1 = await createNote(x.u, input("Transformers cheat sheet"));
  await createNote(x.u, input("Optimisation basics"));
  await createNote(y, input("Transformers of someone else"));
  await createNote(x.u, input("Trashed transformers")).then((n) => deleteNote(x.u, n.id));
  const t = await task(x.u, "Print the lecture 8 slides");
  await task(x.u, "Finished one", { status: "done" });
  await task(x.u, "Trashed", { deletedAt: new Date() });
  await task(y, "Someone else's task");
  const img = await image(x.u, n1.id);
  await prisma.attachment.create({ data: { userId: x.u, noteId: n1.id, filename: "a.pdf", mimeType: "application/pdf", byteSize: 1, storageKey: randomUUID() } });
  let s = await canvas.sources(x.u, x.id, "");
  assert.deepEqual(s.notes.map((n) => n.title).sort(), ["Optimisation basics", "Transformers cheat sheet"]);
  assert.deepEqual(s.tasks.map((n) => n.title), ["Print the lecture 8 slides"]);
  assert.deepEqual(s.images.map((i) => i.id), [img.id]);
  s = await canvas.sources(x.u, x.id, "transform");
  assert.deepEqual(s.notes.map((n) => n.title), ["Transformers cheat sheet"]);
  await canvas.addCard(x.u, x.id, { kind: "note", refId: n1.id });
  await canvas.addCard(x.u, x.id, { kind: "task", refId: t.id });
  s = await canvas.sources(x.u, x.id, "");
  assert.deepEqual(s.notes.map((n) => n.title), ["Optimisation basics"]);
  assert.equal(s.tasks.length, 0);
});

test("a search with percent or underscore signs matches them literally", async () => {
  const { u, id } = await setup();
  await createNote(u, input("100% sure"));
  await createNote(u, input("snake_case"));
  await createNote(u, input("snakeXcase"));
  assert.deepEqual((await canvas.sources(u, id, "snake_")).notes.map((n) => n.title), ["snake_case"]);
  assert.deepEqual((await canvas.sources(u, id, "%")).notes.map((n) => n.title), ["100% sure"]);
  assert.equal((await canvas.sources(u, id, "x".repeat(5000))).notes.length, 0);
});

test("the notes a note links to are offered, and added with a line each, all or none", async () => {
  const { u, id } = await setup();
  const hub = await createNote(u, input("Midterm study plan"));
  const a = await createNote(u, input("Optimisation basics"));
  const b = await createNote(u, input("Exam logistics"));
  const trashed = await createNote(u, input("Old"));
  await prisma.entityLink.createMany({
    data: [a, b, trashed].map((t) => ({ userId: u, sourceType: "note", sourceId: hub.id, targetType: "note", targetId: t.id })),
  });
  await deleteNote(u, trashed.id);
  const v = await canvas.addCard(u, id, { kind: "note", refId: hub.id });
  const hubCard = v.cards[0].id;
  assert.deepEqual((await canvas.linkedNotes(u, id, hubCard)).map((n) => n.title).sort(), ["Exam logistics", "Optimisation basics"]);
  const added = await canvas.addLinkedNotes(u, id, hubCard);
  assert.equal(added.cards.length, 3);
  assert.equal(added.lines.length, 2);
  assert.ok(added.lines.every((l) => l.label === "links to" && (l.a === hubCard || l.b === hubCard)));
  assert.deepEqual(await canvas.linkedNotes(u, id, hubCard), []);
  assert.equal((await canvas.addLinkedNotes(u, id, hubCard)).cards.length, 3);
});

test("linked notes of another account are never offered, even through a forged link row", async () => {
  const x = await setup();
  const y = await newUser();
  const hub = await createNote(x.u, input("Hub"));
  const foreign = await createNote(y, input("Foreign"));
  await prisma.entityLink.create({ data: { userId: x.u, sourceType: "note", sourceId: hub.id, targetType: "note", targetId: foreign.id } });
  const v = await canvas.addCard(x.u, x.id, { kind: "note", refId: hub.id });
  assert.deepEqual(await canvas.linkedNotes(x.u, x.id, v.cards[0].id), []);
  assert.equal((await canvas.addLinkedNotes(x.u, x.id, v.cards[0].id)).cards.length, 1);
});

test("adding linked notes past the card cap adds none of them", async () => {
  const { u, id } = await setup();
  const hub = await createNote(u, input("Hub"));
  const targets = await Promise.all([1, 2, 3].map((i) => createNote(u, input(`T${i}`))));
  await prisma.entityLink.createMany({ data: targets.map((t) => ({ userId: u, sourceType: "note", sourceId: hub.id, targetType: "note", targetId: t.id })) });
  await canvas.addCard(u, id, { kind: "note", refId: hub.id });
  await prisma.canvasCard.createMany({ data: Array.from({ length: MAX_CARDS - 3 }, (_, i) => ({ userId: u, canvasId: id, kind: "text", text: `f${i}`, x: i, y: 0 })) });
  const hubCard = (await canvas.getCanvas(u, id)).cards.find((c) => c.kind === "note")!.id;
  await refuses(canvas.addLinkedNotes(u, id, hubCard), "VALIDATION_ERROR");
  assert.equal(await prisma.canvasCard.count({ where: { canvasId: id } }), MAX_CARDS - 2);
});

test("a text card has no linked notes", async () => {
  const { u, id } = await setup();
  const card = (await canvas.addCard(u, id, { kind: "text", text: "plain" })).cards[0].id;
  assert.deepEqual(await canvas.linkedNotes(u, id, card), []);
});

// --- a whole collection (item 73) ---------------------------------------------------------------------------------------

const everything = (over: Record<string, unknown> = {}) => ({ name: "Papers", view: "table", tag: null, conditions: [], groupBy: null, dateBy: null, columns: [], ...over });
const tagged = (title: string, tag = "paper") => ({ ...input(title, "text of it"), tags: [tag] });

test("a collection's notes are added as cards, only the ones not there yet, and no note changes", async () => {
  const { u, id } = await setup();
  const a = await createNote(u, tagged("Attention"));
  const b = await createNote(u, tagged("Adam"));
  await createNote(u, tagged("Groceries", "home"));
  await createNote(u, tagged("Old paper")).then((n) => deleteNote(u, n.id));
  const c = await collections.createCollection(u, everything({ tag: "paper" }));
  await canvas.addCard(u, id, { kind: "note", refId: a.id });
  const before = await prisma.note.findMany({ where: { userId: u }, orderBy: { id: "asc" } });
  const r = await canvas.addCollection(u, id, c.id);
  assert.deepEqual([r.added.length, r.already, r.left, r.name], [1, 1, 0, "Papers"]);
  assert.deepEqual(r.board.cards.map((x) => x.title).sort(), ["Adam", "Attention"]);
  assert.equal(r.added[0], cardByTitle(r.board, "Adam").id);
  assert.equal(cardByTitle(r.board, "Adam").href, `/notes/${b.id}`);
  assert.deepEqual(await prisma.note.findMany({ where: { userId: u }, orderBy: { id: "asc" } }), before);
  const again = await canvas.addCollection(u, id, c.id);
  assert.deepEqual([again.added.length, again.already], [0, 2]);
});

test("a locked note in a collection is added by its title only", async () => {
  const { u, id } = await setup();
  const n = await createNote(u, tagged("Secret"));
  await prisma.note.update({ where: { id: n.id }, data: { locked: true, content: "nxl1:cipher" } });
  const c = await collections.createCollection(u, everything());
  const card = (await canvas.addCollection(u, id, c.id)).board.cards[0];
  assert.deepEqual([card.title, card.state, card.excerpt], ["Secret", "locked", null]);
});

test("a collection fills the board to its limit and says how many were left out; a full board is refused", async () => {
  const { u, id } = await setup();
  for (let i = 0; i < 5; i += 1) await createNote(u, tagged(`P${i}`));
  const c = await collections.createCollection(u, everything());
  await prisma.canvasCard.createMany({ data: Array.from({ length: MAX_CARDS - 3 }, (_, i) => ({ userId: u, canvasId: id, kind: "text", text: `f${i}`, x: i, y: 0 })) });
  const r = await canvas.addCollection(u, id, c.id);
  assert.deepEqual([r.added.length, r.left, r.board.cards.length], [3, 2, MAX_CARDS]);
  assert.deepEqual(r.board.cards.filter((x) => x.kind === "note").map((x) => x.title), ["P4", "P3", "P2"]);
  await refuses(canvas.addCollection(u, id, c.id), "VALIDATION_ERROR");
  assert.equal(await prisma.canvasCard.count({ where: { canvasId: id } }), MAX_CARDS);
});

test("adding the same collection twice at once adds each note once", async () => {
  const { u, id } = await setup();
  for (let i = 0; i < 6; i += 1) await createNote(u, tagged(`P${i}`));
  const c = await collections.createCollection(u, everything());
  const all = await Promise.all([1, 2, 3, 4].map(() => canvas.addCollection(u, id, c.id)));
  assert.equal(all.reduce((n, r) => n + r.added.length, 0), 6);
  assert.equal(await prisma.canvasCard.count({ where: { canvasId: id } }), 6);
});

test("another account's collection or board, a missing one and a bad id add nothing", async () => {
  const x = await setup();
  const y = await setup();
  await createNote(x.u, tagged("Mine"));
  await createNote(y.u, tagged("Theirs"));
  const mine = await collections.createCollection(x.u, everything());
  const theirs = await collections.createCollection(y.u, everything());
  await refuses(canvas.addCollection(x.u, x.id, theirs.id), "RESOURCE_NOT_FOUND");
  await refuses(canvas.addCollection(x.u, y.id, mine.id), "RESOURCE_NOT_FOUND");
  for (const bad of [null, 7, {}, [mine.id], "", randomUUID()]) await refuses(canvas.addCollection(x.u, x.id, bad), "RESOURCE_NOT_FOUND");
  assert.equal(await prisma.canvasCard.count({ where: { canvasId: { in: [x.id, y.id] } } }), 0);
});

test("the query that adds the cards refuses another account's board by itself", async () => {
  const x = await setup();
  const y = await setup();
  assert.equal(await addNoteCards(x.u, y.id, () => [{ refId: randomUUID(), x: 0, y: 0 }]), null);
  assert.equal(await prisma.canvasCard.count({ where: { canvasId: y.id } }), 0);
});

test("a collection whose property was removed adds nothing rather than every note", async () => {
  const { u, id } = await setup();
  await props.createDefinition(u, { name: "Rating", type: "number" });
  await createNote(u, tagged("P"));
  const c = await collections.createCollection(u, everything({ conditions: [{ property: "Rating", op: "gt", value: 3 }] }));
  await prisma.propertyDefinition.deleteMany({ where: { userId: u } });
  assert.equal((await canvas.addCollection(u, id, c.id)).added.length, 0);
});

test("several cards are taken off at once, only from the caller's own board, and the notes stay", async () => {
  const x = await setup();
  const y = await setup();
  for (let i = 0; i < 3; i += 1) await createNote(x.u, tagged(`P${i}`));
  const c = await collections.createCollection(x.u, everything());
  await canvas.addCard(x.u, x.id, { kind: "text", text: "keep me" });
  const r = await canvas.addCollection(x.u, x.id, c.id);
  const foreign = (await canvas.addCard(y.u, y.id, { kind: "text", text: "theirs" })).cards[0].id;
  await refuses(canvas.removeCards(y.u, x.id, r.added), "RESOURCE_NOT_FOUND");
  for (const bad of [null, "x", [], [7], Array.from({ length: MAX_CARDS + 1 }, () => randomUUID())]) await refuses(canvas.removeCards(x.u, x.id, bad), "VALIDATION_ERROR");
  const after = await canvas.removeCards(x.u, x.id, [...r.added, foreign]);
  assert.deepEqual(after.cards.map((k) => k.title), ["keep me"]);
  assert.equal(await prisma.canvasCard.count({ where: { id: foreign } }), 1);
  assert.equal(await prisma.note.count({ where: { userId: x.u, deletedAt: null } }), 3);
});

test("the add panel offers the caller's own collections, filtered by what is typed", async () => {
  const x = await setup();
  const y = await newUser();
  const c = await collections.createCollection(x.u, everything());
  await collections.createCollection(x.u, everything({ name: "Recipes" }));
  await collections.createCollection(y, everything({ name: "Papers of someone else" }));
  assert.deepEqual((await canvas.sources(x.u, x.id, "")).collections.map((k) => k.name).sort(), ["Papers", "Recipes"]);
  assert.deepEqual((await canvas.sources(x.u, x.id, "pap")).collections, [{ id: c.id, name: "Papers" }]);
});

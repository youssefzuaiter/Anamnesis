/**
 * Collections (ROADMAP item 62) against a real Postgres. What must NOT happen: another account's collection read, changed or
 * deleted; another account's notes in a result; trashed notes in a result; an invalid filter stored; a removed property
 * quietly matching everything; a collection changing a note.
 */
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/api-response";
import * as collections from "@/services/collection-service";
import * as props from "@/services/note-property-service";
import { createNote, deleteNote } from "@/services/note-service";
import { MAX_COLLECTIONS } from "@/lib/collection";

const made: string[] = [];
const newUser = async () => {
  const user = await prisma.user.create({ data: { email: `coll-${randomUUID()}@test.local`, passwordHash: "x" } });
  made.push(user.id);
  return user.id;
};
after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});

const input = (title: string, tags: string[] = []) => ({ title, content: "text", tags, isFavorite: false, projectId: null, courseId: null });
const refuses = async (promise: Promise<unknown>, code: string) =>
  assert.rejects(promise, (error) => error instanceof AppError && error.code === code, `expected ${code}`);
const spec = (over: Record<string, unknown> = {}) => ({ name: "Papers", view: "table", tag: null, conditions: [], groupBy: null, dateBy: null, columns: [], ...over });

async function setup() {
  const u = await newUser();
  await props.createDefinition(u, { name: "Status", type: "select", options: ["To read", "Reading", "Done"] });
  await props.createDefinition(u, { name: "Due", type: "date" });
  await props.createDefinition(u, { name: "Rating", type: "number" });
  const a = await createNote(u, input("Attention", ["paper"]));
  const b = await createNote(u, input("Adam", ["paper"]));
  const c = await createNote(u, input("Groceries", []));
  await props.setNoteProperty(u, a.id, "Status", "Reading");
  await props.setNoteProperty(u, a.id, "Due", "2026-12-23");
  await props.setNoteProperty(u, a.id, "Rating", 5);
  await props.setNoteProperty(u, b.id, "Status", "Done");
  await props.setNoteProperty(u, c.id, "Status", "Reading");
  return { u, a: a.id, b: b.id, c: c.id };
}
const titles = async (u: string, id: string) => (await collections.runCollection(u, id)).rows.map((r) => r.title).sort();

test("a collection with a tag and a condition lists exactly the notes that satisfy both", async () => {
  const { u } = await setup();
  const { id } = await collections.createCollection(u, spec({ tag: "paper", conditions: [{ property: "Status", op: "is", value: "reading" }] }));
  assert.deepEqual(await titles(u, id), ["Attention"]);
  const all = await collections.createCollection(u, spec({ name: "Reading", conditions: [{ property: "Status", op: "is", value: "Reading" }] }));
  assert.deepEqual(await titles(u, all.id), ["Attention", "Groceries"]);
  const none = await collections.createCollection(u, spec({ name: "Everything" }));
  assert.deepEqual(await titles(u, none.id), ["Adam", "Attention", "Groceries"]);
});

test("an invalid filter is refused and nothing is stored", async () => {
  const u = await newUser();
  await props.createDefinition(u, { name: "Status", type: "select", options: ["A"] });
  const bad: unknown[] = [
    spec({ name: "" }),
    spec({ view: "gallery" }),
    spec({ view: "board" }),
    spec({ conditions: [{ property: "Nope", op: "is", value: "x" }] }),
    spec({ conditions: [{ property: "Status", op: "is", value: "Z" }] }),
    { ...spec(), userId: "someone-else" },
    "text",
    null,
  ];
  for (const raw of bad) await refuses(collections.createCollection(u, raw), "VALIDATION_ERROR");
  assert.equal(await prisma.collection.count({ where: { userId: u } }), 0);
});

test("another account's notes never appear, and trashed notes drop out", async () => {
  const { u, a } = await setup();
  const v = await newUser();
  await props.createDefinition(v, { name: "Status", type: "select", options: ["Reading"] });
  const other = await createNote(v, input("Other's", ["paper"]));
  await props.setNoteProperty(v, other.id, "Status", "Reading");
  const { id } = await collections.createCollection(u, spec({ tag: "paper" }));
  assert.deepEqual(await titles(u, id), ["Adam", "Attention"]);
  await deleteNote(u, a);
  assert.deepEqual(await titles(u, id), ["Adam"]);
});

test("another account's collection cannot be read, run, changed or deleted, and a missing one is the same refusal", async () => {
  const { u } = await setup();
  const v = await newUser();
  const { id } = await collections.createCollection(u, spec());
  await refuses(collections.runCollection(v, id), "RESOURCE_NOT_FOUND");
  await refuses(collections.getSpec(v, id), "RESOURCE_NOT_FOUND");
  await refuses(collections.updateCollection(v, id, spec({ name: "Hijacked" })), "RESOURCE_NOT_FOUND");
  await refuses(collections.deleteCollection(v, id), "RESOURCE_NOT_FOUND");
  await refuses(collections.deleteCollection(u, randomUUID()), "RESOURCE_NOT_FOUND");
  await refuses(collections.runCollection(u, 5), "RESOURCE_NOT_FOUND");
  assert.equal((await prisma.collection.findUniqueOrThrow({ where: { id } })).name, "Papers");
  assert.deepEqual((await collections.listCollections(v)), []);
});

test("an update replaces the filter, and an invalid update changes nothing", async () => {
  const { u } = await setup();
  const { id } = await collections.createCollection(u, spec({ conditions: [{ property: "Status", op: "is", value: "Done" }] }));
  assert.deepEqual(await titles(u, id), ["Adam"]);
  await collections.updateCollection(u, id, spec({ name: "Reading now", conditions: [{ property: "Status", op: "is", value: "Reading" }] }));
  assert.deepEqual(await titles(u, id), ["Attention", "Groceries"]);
  await refuses(collections.updateCollection(u, id, spec({ conditions: [{ property: "Nope", op: "set", value: null }] })), "VALIDATION_ERROR");
  assert.equal((await prisma.collection.findUniqueOrThrow({ where: { id } })).name, "Reading now");
});

test("at most 30 collections an account", async () => {
  const u = await newUser();
  for (let i = 0; i < MAX_COLLECTIONS; i += 1) await collections.createCollection(u, spec({ name: `C${i}` }));
  await refuses(collections.createCollection(u, spec({ name: "One too many" })), "VALIDATION_ERROR");
  assert.equal(await prisma.collection.count({ where: { userId: u } }), MAX_COLLECTIONS);
});

test("removing a property a collection uses leaves it matching nothing, reports the name, and never everything", async () => {
  const { u } = await setup();
  const { id } = await collections.createCollection(u, spec({ view: "board", groupBy: "Status", conditions: [{ property: "Rating", op: "set", value: null }] }));
  assert.deepEqual(await titles(u, id), ["Attention"]);
  const rating = (await props.listDefinitions(u)).find((d) => d.name === "Rating")!;
  await props.deleteDefinition(u, rating.id);
  const run = await collections.runCollection(u, id);
  assert.deepEqual(run.rows, []);
  assert.deepEqual(run.missing, ["Rating"]);
  const status = (await props.listDefinitions(u)).find((d) => d.name === "Status")!;
  await props.deleteDefinition(u, status.id);
  const after = await collections.runCollection(u, id);
  assert.deepEqual(after.missing.sort(), ["Rating", "Status"]);
  assert.deepEqual(after.rows, []);
});

test("a collection that only groups by a removed property still lists its notes, and says what is missing", async () => {
  const { u } = await setup();
  const { id } = await collections.createCollection(u, spec({ view: "board", groupBy: "Status", tag: "paper" }));
  const status = (await props.listDefinitions(u)).find((d) => d.name === "Status")!;
  await props.deleteDefinition(u, status.id);
  const run = await collections.runCollection(u, id);
  assert.deepEqual(run.missing, ["Status"]);
  assert.deepEqual(run.rows.map((r) => r.title).sort(), ["Adam", "Attention"]);
});

test("running a collection changes no note", async () => {
  const { u, a } = await setup();
  const before = await prisma.note.findUniqueOrThrow({ where: { id: a } });
  const { id } = await collections.createCollection(u, spec());
  await collections.runCollection(u, id);
  const after = await prisma.note.findUniqueOrThrow({ where: { id: a } });
  assert.deepEqual([after.updatedAt, after.properties, after.title], [before.updatedAt, before.properties, before.title]);
});

test("a hand-damaged stored filter is read leniently and never throws", async () => {
  const { u } = await setup();
  const row = await prisma.collection.create({ data: { userId: u, name: "Damaged", view: "nonsense", conditions: [{ property: "Status", op: "bogus" }, 5, { property: "Status", op: "is", value: "Reading" }], columns: ["Status"] } });
  const run = await collections.runCollection(u, row.id);
  assert.equal(run.spec.view, "table");
  assert.deepEqual(run.rows.map((r) => r.title).sort(), ["Attention", "Groceries"]);
});

test("deleting an account removes its collections", async () => {
  const u = await newUser();
  await collections.createCollection(u, spec());
  await prisma.user.delete({ where: { id: u } });
  assert.equal(await prisma.collection.count({ where: { userId: u } }), 0);
});

// --- several views, cards and new notes from a column (item 72) -----------------------------------------------------------

const view = (over: Record<string, unknown> = {}) => ({ name: "By date", view: "week", groupBy: null, dateBy: "Due", columns: [], ...over });
const board = (over: Record<string, unknown> = {}) => spec({ name: "Board", view: "board", groupBy: "Status", tag: "paper", ...over });

test("a collection gets more views, each renamed and removed on its own, and editing the collection keeps them", async () => {
  const { u } = await setup();
  const { id } = await collections.createCollection(u, board());
  assert.deepEqual((await collections.runCollection(u, id)).views, []);
  const week = await collections.addView(u, id, view());
  const table = await collections.addView(u, id, view({ name: "Rated", view: "table", dateBy: null, columns: ["Rating"] }));
  const run = await collections.runCollection(u, id, { view: week.id });
  assert.deepEqual(run.views.map((v) => v.name), ["By date", "Rated"]);
  assert.deepEqual([run.active, run.spec.view, run.spec.dateBy], [week.id, "week", "Due"]);
  assert.deepEqual(run.rows.map((r) => r.title).sort(), ["Adam", "Attention"], "the same filter in every view");
  await collections.renameView(u, id, week.id, "  Due   dates ");
  await collections.updateCollection(u, id, board({ name: "Renamed" }));
  assert.deepEqual((await collections.runCollection(u, id)).views.map((v) => v.name), ["Due dates", "Rated"]);
  await collections.removeView(u, id, week.id);
  const after = await collections.runCollection(u, id, { view: week.id });
  assert.deepEqual([after.views.map((v) => v.id), after.active, after.spec.view], [[table.id], null, "board"], "a removed view opens the first one");
});

test("a view that does not fit is refused, the list is capped, and several added at once all stay", async () => {
  const { u } = await setup();
  const { id } = await collections.createCollection(u, board());
  for (const raw of [null, view({ dateBy: "Status" }), view({ name: "" }), { ...view(), id: "mine" }, { ...view(), userId: u }]) await refuses(collections.addView(u, id, raw), "VALIDATION_ERROR");
  assert.equal((await collections.runCollection(u, id)).views.length, 0);
  const names = ["A", "B", "C", "D", "E", "F", "G"];
  await Promise.all(names.map((name) => collections.addView(u, id, view({ name }))));
  assert.deepEqual((await collections.runCollection(u, id)).views.map((v) => v.name).sort(), names);
  await refuses(collections.addView(u, id, view({ name: "Eighth" })), "VALIDATION_ERROR");
  const first = (await collections.runCollection(u, id)).views[0];
  for (const name of ["", "x".repeat(61), 5, null, "a\nb"]) await refuses(collections.renameView(u, id, first.id, name), "VALIDATION_ERROR");
  for (const bad of ["gone", null, 5, "__proto__"]) {
    await refuses(collections.renameView(u, id, bad, "X"), "RESOURCE_NOT_FOUND");
    await refuses(collections.removeView(u, id, bad), "RESOURCE_NOT_FOUND");
  }
});

test("another account cannot add, rename or remove a view, or make a note through a collection", async () => {
  const { u } = await setup();
  const { id } = await collections.createCollection(u, board());
  const v = await collections.addView(u, id, view());
  const other = await newUser();
  await props.createDefinition(other, { name: "Status", type: "select", options: ["Reading"] });
  await props.createDefinition(other, { name: "Due", type: "date" });
  await refuses(collections.addView(other, id, view()), "RESOURCE_NOT_FOUND");
  await refuses(collections.renameView(other, id, v.id, "Stolen"), "RESOURCE_NOT_FOUND");
  await refuses(collections.removeView(other, id, v.id), "RESOURCE_NOT_FOUND");
  await refuses(collections.addNote(other, id, { title: "x", property: "Status", option: "Reading" }), "RESOURCE_NOT_FOUND");
  assert.deepEqual((await collections.runCollection(u, id)).views.map((x) => x.name), ["By date"]);
  assert.equal(await prisma.note.count({ where: { userId: other } }), 0);
});

test("a grouping or a dropped condition asked for in the address changes only what is shown", async () => {
  const { u } = await setup();
  await props.createDefinition(u, { name: "Mood", type: "select", options: ["Good"] });
  const { id } = await collections.createCollection(u, board({ conditions: [{ property: "Rating", op: "gt", value: 3 }, { property: "Status", op: "set", value: null }] }));
  assert.deepEqual((await collections.runCollection(u, id)).rows.map((r) => r.title), ["Attention"]);
  const wide = await collections.runCollection(u, id, { group: "Mood", without: [0] });
  assert.deepEqual([wide.spec.groupBy, wide.rows.map((r) => r.title).sort(), wide.saved.conditions.length], ["Mood", ["Adam", "Attention"], 2]);
  for (const group of ["Due", "Nope", null, 5]) assert.equal((await collections.runCollection(u, id, { group })).spec.groupBy, "Status");
  assert.deepEqual((await collections.runCollection(u, id, { without: [7, -1, 0.5] })).rows.map((r) => r.title), ["Attention"]);
  assert.equal((await collections.runCollection(u, id)).spec.groupBy, "Status", "nothing was saved");
});

test("a new note from a column has the collection's tag and that option, and says when the filter hides it", async () => {
  const { u } = await setup();
  const plain = await collections.createCollection(u, board());
  const made1 = await collections.addNote(u, plain.id, { title: "  Fresh ", property: "Status", option: "Done" });
  assert.equal(made1.shown, true);
  const row = await prisma.note.findUniqueOrThrow({ where: { id: made1.id } });
  assert.deepEqual([row.userId, row.title, row.tags, row.properties], [u, "Fresh", ["paper"], { Status: "Done" }]);
  const picky = await collections.createCollection(u, board({ name: "Picky", conditions: [{ property: "Rating", op: "set", value: null }] }));
  assert.equal((await collections.addNote(u, picky.id, { title: "Hidden", property: "Status", option: "Done" })).shown, false);
  const before = await prisma.note.count({ where: { userId: u } });
  const good = { title: "T", property: "Status", option: "Done" };
  for (const raw of [null, { ...good, title: " " }, { ...good, title: "x".repeat(201) }, { ...good, option: "Nope" }, { ...good, property: "Due" }, { ...good, property: "Nope" }, { ...good, userId: u }]) await refuses(collections.addNote(u, plain.id, raw), "VALIDATION_ERROR");
  assert.equal(await prisma.note.count({ where: { userId: u } }), before);
});

test("cards carry a short plain preview and the course, never a locked note's text or another account's", async () => {
  const { u, a, b } = await setup();
  const course = await prisma.course.create({ data: { userId: u, code: "CMP1", title: "Machines", term: "Fall 2026" } });
  await prisma.note.update({ where: { id: a }, data: { content: `# Head\n\n**Bold** words ${"long ".repeat(100)}`, courseId: course.id } });
  await prisma.note.update({ where: { id: b }, data: { content: "nxl1:SECRETCIPHER", locked: true } });
  const { id } = await collections.createCollection(u, board());
  const cards = await collections.cardDetails(u, [a, b]);
  assert.match(cards[a].excerpt, /^Head Bold words long/);
  assert.ok(cards[a].excerpt.length <= 121);
  assert.equal(cards[a].place, "CMP1");
  assert.equal(cards[b].excerpt, "");
  assert.ok(!JSON.stringify(cards).includes("SECRET"));
  assert.deepEqual(await collections.cardDetails(await newUser(), [a, b]), {});
  assert.ok((await collections.runCollection(u, id)).rows.length === 2);
});

test("notes of the collection that are due to come back are listed, and only those", async () => {
  const { u, a, b, c } = await setup();
  const past = new Date(Date.now() - 1000);
  for (const [noteId, nextAt] of [[a, past], [b, new Date(Date.now() + 86_400_000)], [c, past]] as const) await prisma.noteResurface.create({ data: { userId: u, noteId, step: 0, nextAt } });
  assert.deepEqual((await collections.dueInCollection(u, [a, b])).map((d) => d.title), ["Attention"]);
  assert.deepEqual(await collections.dueInCollection(await newUser(), [a, b, c]), []);
});

test("the revisit dates of a table are the caller's own, and only for the notes asked about", async () => {
  const { u, a, b, c } = await setup();
  const at = new Date("2032-03-10T09:00:00Z");
  for (const noteId of [a, c]) await prisma.noteResurface.create({ data: { userId: u, noteId, step: 0, nextAt: at } });
  assert.deepEqual(await collections.revisitDates(u, [a, b]), { [a]: at });
  assert.deepEqual(await collections.revisitDates(await newUser(), [a, b, c]), {});
  assert.deepEqual(await collections.revisitDates(u, []), {});
});

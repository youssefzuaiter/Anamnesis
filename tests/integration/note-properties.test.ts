/**
 * Typed note properties (ROADMAP item 61) against a real Postgres. What matters is what must NOT happen: another account's
 * note or definition touched, a value that does not fit its type stored, a note save wiping the properties, a locked or
 * trashed note written, a property name used as an object key doing damage.
 */
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/api-response";
import * as props from "@/services/note-property-service";
import { createNote, updateNote, deleteNote } from "@/services/note-service";
import { MAX_PROPERTY_DEFINITIONS } from "@/lib/note-properties";

const made: string[] = [];
const newUser = async () => {
  const user = await prisma.user.create({ data: { email: `props-${randomUUID()}@test.local`, passwordHash: "x" } });
  made.push(user.id);
  return user.id;
};
after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});

const input = (title: string, content = "text") => ({ title, content, tags: [], isFavorite: false, projectId: null, courseId: null });
const stored = async (id: string) => (await prisma.note.findUniqueOrThrow({ where: { id } })).properties;
const refuses = async (promise: Promise<unknown>, code: string) =>
  assert.rejects(promise, (error) => error instanceof AppError && error.code === code, `expected ${code}`);

test("a definition is created, listed in order, and a name is unique ignoring case", async () => {
  const u = await newUser();
  await props.createDefinition(u, { name: "  Status ", type: "select", options: ["To read", "Done"] });
  await props.createDefinition(u, { name: "Rating", type: "number" });
  assert.deepEqual((await props.listDefinitions(u)).map((d) => [d.name, d.type, d.options]), [["Status", "select", ["To read", "Done"]], ["Rating", "number", []]]);
  await refuses(props.createDefinition(u, { name: "status", type: "text" }), "VALIDATION_ERROR");
  // Another account may use the same name.
  const v = await newUser();
  await props.createDefinition(v, { name: "Status", type: "text" });
});

test("a definition with a bad name, type or options writes nothing", async () => {
  const u = await newUser();
  for (const bad of [
    { name: "Title", type: "text" },
    { name: "__proto__", type: "text" },
    { name: "", type: "text" },
    { name: "X", type: "formula" },
    { name: "X", type: "select" },
    { name: "X", type: "select", options: [] },
    { name: "X", type: "text", extra: 1 },
    null,
    "Status",
  ]) {
    await refuses(props.createDefinition(u, bad), "VALIDATION_ERROR");
  }
  assert.equal(await prisma.propertyDefinition.count({ where: { userId: u } }), 0);
});

test("an account holds at most 30 definitions", async () => {
  const u = await newUser();
  for (let i = 0; i < MAX_PROPERTY_DEFINITIONS; i += 1) await props.createDefinition(u, { name: `P${i}`, type: "text" });
  await refuses(props.createDefinition(u, { name: "One more", type: "text" }), "VALIDATION_ERROR");
  assert.equal(await prisma.propertyDefinition.count({ where: { userId: u } }), MAX_PROPERTY_DEFINITIONS);
});

test("two requests for the same name leave one definition and one clean refusal", async () => {
  const u = await newUser();
  const results = await Promise.allSettled([1, 2, 3].map(() => props.createDefinition(u, { name: "Race", type: "text" })));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  for (const r of results) if (r.status === "rejected") assert.ok(r.reason instanceof AppError && r.reason.code === "VALIDATION_ERROR");
  assert.equal(await prisma.propertyDefinition.count({ where: { userId: u } }), 1);
});

test("a value is stored under its property's name, read back in definition order, and cleared by an empty value", async () => {
  const u = await newUser();
  await props.createDefinition(u, { name: "Status", type: "select", options: ["To read", "Done"] });
  await props.createDefinition(u, { name: "Rating", type: "number" });
  await props.createDefinition(u, { name: "Reviewed", type: "checkbox" });
  const note = await createNote(u, input("Paper"));
  await props.setNoteProperty(u, note.id, "Rating", 4);
  await props.setNoteProperty(u, note.id, "Status", "done");
  await props.setNoteProperty(u, note.id, "Reviewed", false);
  assert.deepEqual(await stored(note.id), { Status: "Done", Rating: 4, Reviewed: false });
  const view = await props.noteProperties(u, note.id);
  assert.deepEqual(view.values.map((v) => [v.name, v.value]), [["Status", "Done"], ["Rating", 4], ["Reviewed", false]]);
  await props.setNoteProperty(u, note.id, "Rating", "");
  assert.deepEqual(await stored(note.id), { Status: "Done", Reviewed: false });
});

test("a value that does not fit its type, an unknown property and an unusable name are refused and write nothing", async () => {
  const u = await newUser();
  await props.createDefinition(u, { name: "Status", type: "select", options: ["A"] });
  await props.createDefinition(u, { name: "Due", type: "date" });
  const note = await createNote(u, input("N"));
  await refuses(props.setNoteProperty(u, note.id, "Status", "Z"), "VALIDATION_ERROR");
  await refuses(props.setNoteProperty(u, note.id, "Due", "2026-02-30"), "VALIDATION_ERROR");
  await refuses(props.setNoteProperty(u, note.id, "Nope", "x"), "RESOURCE_NOT_FOUND");
  await refuses(props.setNoteProperty(u, note.id, "__proto__", "x"), "RESOURCE_NOT_FOUND");
  await refuses(props.setNoteProperty(u, note.id, 5, "x"), "VALIDATION_ERROR");
  assert.equal(await stored(note.id), null);
});

test("a note save does not touch the properties, and a title or text change keeps them", async () => {
  const u = await newUser();
  await props.createDefinition(u, { name: "Rating", type: "number" });
  const note = await createNote(u, input("Before"));
  await props.setNoteProperty(u, note.id, "Rating", 5);
  await updateNote(u, note.id, input("After", "new text"));
  assert.deepEqual(await stored(note.id), { Rating: 5 });
});

test("another account's note and definition are the same refusal as a missing one, and nothing is written", async () => {
  const a = await newUser();
  const b = await newUser();
  await props.createDefinition(a, { name: "Rating", type: "number" });
  await props.createDefinition(b, { name: "Rating", type: "number" });
  const note = await createNote(a, input("Mine"));
  await refuses(props.setNoteProperty(b, note.id, "Rating", 1), "RESOURCE_NOT_FOUND");
  await refuses(props.setNoteProperty(b, randomUUID(), "Rating", 1), "RESOURCE_NOT_FOUND");
  assert.equal(await stored(note.id), null);
  const defA = (await props.listDefinitions(a))[0];
  await refuses(props.deleteDefinition(b, defA.id), "RESOURCE_NOT_FOUND");
  await refuses(props.addOption(b, defA.id, "x"), "RESOURCE_NOT_FOUND");
  assert.equal(await prisma.propertyDefinition.count({ where: { userId: a } }), 1);
  assert.deepEqual((await props.noteProperties(b, note.id).catch((e) => e)).code, "RESOURCE_NOT_FOUND");
});

test("a trashed note and a locked note are not written", async () => {
  const u = await newUser();
  await props.createDefinition(u, { name: "Rating", type: "number" });
  const trashed = await createNote(u, input("Trashed"));
  await deleteNote(u, trashed.id);
  await refuses(props.setNoteProperty(u, trashed.id, "Rating", 1), "RESOURCE_NOT_FOUND");
  const locked = await createNote(u, input("Locked"));
  await prisma.note.update({ where: { id: locked.id }, data: { locked: true } });
  await refuses(props.setNoteProperty(u, locked.id, "Rating", 1), "FORBIDDEN");
  assert.equal(await stored(trashed.id), null);
  assert.equal(await stored(locked.id), null);
});

test("adding an option to a select makes it usable; a non-select, a duplicate and a 21st option are refused", async () => {
  const u = await newUser();
  const select = await props.createDefinition(u, { name: "Status", type: "select", options: ["A"] });
  const text = await props.createDefinition(u, { name: "T", type: "text" });
  const note = await createNote(u, input("N"));
  await refuses(props.setNoteProperty(u, note.id, "Status", "B"), "VALIDATION_ERROR");
  await props.addOption(u, select.id, " B ");
  await props.setNoteProperty(u, note.id, "Status", "b");
  assert.deepEqual(await stored(note.id), { Status: "B" });
  await refuses(props.addOption(u, select.id, "a"), "VALIDATION_ERROR");
  await refuses(props.addOption(u, text.id, "x"), "VALIDATION_ERROR");
  for (let i = 0; i < 18; i += 1) await props.addOption(u, select.id, `o${i}`);
  await refuses(props.addOption(u, select.id, "one too many"), "VALIDATION_ERROR");
});

test("deleting a definition removes that property from every one of the account's notes and from no one else's", async () => {
  const a = await newUser();
  const b = await newUser();
  await props.createDefinition(a, { name: "Rating", type: "number" });
  await props.createDefinition(a, { name: "Keep", type: "text" });
  await props.createDefinition(b, { name: "Rating", type: "number" });
  const n1 = await createNote(a, input("1"));
  const n2 = await createNote(a, input("2"));
  const other = await createNote(b, input("other"));
  for (const id of [n1.id, n2.id]) {
    await props.setNoteProperty(a, id, "Rating", 3);
    await props.setNoteProperty(a, id, "Keep", "x");
  }
  await props.setNoteProperty(b, other.id, "Rating", 9);
  const def = (await props.listDefinitions(a)).find((d) => d.name === "Rating")!;
  await props.deleteDefinition(a, def.id);
  assert.deepEqual(await stored(n1.id), { Keep: "x" });
  assert.deepEqual(await stored(n2.id), { Keep: "x" });
  assert.deepEqual(await stored(other.id), { Rating: 9 });
  // A new property with the same name starts empty: the old values are gone, not waiting to reappear.
  await props.createDefinition(a, { name: "Rating", type: "number" });
  assert.equal((await props.noteProperties(a, n1.id)).values.some((v) => v.name === "Rating"), false);
});

test("setting a property is atomic: two different properties set at once both stay", async () => {
  const u = await newUser();
  await props.createDefinition(u, { name: "A", type: "number" });
  await props.createDefinition(u, { name: "B", type: "number" });
  const note = await createNote(u, input("Race"));
  await Promise.all([props.setNoteProperty(u, note.id, "A", 1), props.setNoteProperty(u, note.id, "B", 2)]);
  assert.deepEqual(await stored(note.id), { A: 1, B: 2 });
});

test("a property name that looks like a JSON path or an operator is just a name", async () => {
  const u = await newUser();
  const odd = `a"b'c{d}\\e,f`;
  await props.createDefinition(u, { name: odd, type: "text" });
  const note = await createNote(u, input("Odd"));
  await props.setNoteProperty(u, note.id, odd, "v");
  assert.deepEqual(await stored(note.id), { [odd]: "v" });
  await props.deleteDefinition(u, (await props.listDefinitions(u))[0].id);
  assert.deepEqual(await stored(note.id), {});
});

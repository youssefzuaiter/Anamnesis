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

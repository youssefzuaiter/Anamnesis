/**
 * Saving a note that was changed since it was opened (ROADMAP item 78), against a real Postgres.
 * `updateNote` tries to re-embed the note; with Ollama off that logs a warning and carries on.
 */
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/api-response";
import { fieldsOf, fingerprint } from "@/lib/note-draft";
import * as noteService from "@/services/note-service";
import { listVersions } from "@/repositories/note-repository";

const created: string[] = [];
async function newUser() {
  const user = await prisma.user.create({ data: { email: `conflict-${randomUUID()}@test.local`, passwordHash: "x" } });
  created.push(user.id);
  return user.id;
}
after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: created } } });
  await prisma.$disconnect();
});

const input = (content: string, over = {}) => ({ title: "Lecture", content, tags: ["a"], isFavorite: false, projectId: null, courseId: null, ...over });
const text = async (id: string) => (await prisma.note.findUniqueOrThrow({ where: { id } })).content;
const code = (expected: string) => (error: unknown) => error instanceof AppError && error.code === expected;

async function opened(user: string) {
  const note = await prisma.note.create({ data: { ...input("one"), userId: user } });
  return { id: note.id, base: fingerprint(fieldsOf(note)) };
}

test("a save over a version the person has not seen is refused, and changes nothing", async () => {
  const me = await newUser();
  const { id, base } = await opened(me);
  await noteService.updateNote(me, id, input("two, elsewhere"), base);
  await assert.rejects(noteService.updateNote(me, id, input("two, here"), base), code("CONFLICT"));
  assert.equal(await text(id), "two, elsewhere");
  assert.equal((await listVersions(me, id)).length, 1);
});

test("after seeing the newer version the save goes through, and the newer text is in History", async () => {
  const me = await newUser();
  const { id } = await opened(me);
  const newer = await noteService.updateNote(me, id, input("newer"));
  await noteService.updateNote(me, id, input("mine"), fingerprint(fieldsOf(newer)));
  assert.equal(await text(id), "mine");
  assert.deepEqual((await prisma.noteVersion.findMany({ where: { noteId: id }, orderBy: { createdAt: "desc" } })).map((v) => v.content), ["newer", "one"]);
});

test("a change to the tags alone counts; one that does not touch the form's fields does not", async () => {
  const me = await newUser();
  const a = await opened(me);
  await prisma.note.update({ where: { id: a.id }, data: { tags: ["a", "b"] } });
  await assert.rejects(noteService.updateNote(me, a.id, input("two"), a.base), code("CONFLICT"));
  const b = await opened(me);
  await prisma.note.update({ where: { id: b.id }, data: { properties: { status: "x" } } });
  await noteService.updateNote(me, b.id, input("two"), b.base);
  assert.equal(await text(b.id), "two");
});

test("saving what is already there is not a conflict, as when a save arrived but its answer did not", async () => {
  const me = await newUser();
  const { id, base } = await opened(me);
  await noteService.updateNote(me, id, input("two"), base);
  await noteService.updateNote(me, id, input("two"), base);
  assert.equal((await listVersions(me, id)).length, 1);
});

test("of several saves at the same moment from the same version, one wins and the others are told", async () => {
  const me = await newUser();
  const { id, base } = await opened(me);
  const results = await Promise.allSettled(["x", "y", "z"].map((t) => noteService.updateNote(me, id, input(t), base)));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  for (const r of results) if (r.status === "rejected") assert.ok(code("CONFLICT")(r.reason), String(r.reason));
});

test("another account is told the note does not exist, not that it changed", async () => {
  const { id } = await opened(await newUser());
  await assert.rejects(noteService.updateNote(await newUser(), id, input("x"), "guess"), code("RESOURCE_NOT_FOUND"));
  assert.equal(await text(id), "one");
});

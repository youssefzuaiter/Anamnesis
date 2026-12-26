/**
 * What the note's page and the preview beside the text box look up (ROADMAP item 82), against a real Postgres. The
 * preview takes any text from the browser, so text that names another account's things must find nothing.
 */
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { createNote } from "@/services/note-service";
import { readingContext } from "@/services/note-render-service";
import { createReference } from "@/services/reference-service";

const made: string[] = [];
const newUser = async () => {
  const user = await prisma.user.create({ data: { email: `note-render-${randomUUID()}@test.local`, passwordHash: "x" } });
  made.push(user.id);
  return user.id;
};
after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});

const TEXT = "See [[Momentum]] and [[Nothing]], as in [@kingma2014].\n\n![[Momentum]]";

test("text finds the caller's own notes and references, writes nothing, and finds nobody else's", async () => {
  const me = await newUser();
  const other = await newUser();
  const note = await createNote(me, { title: "Momentum", content: "Private words", tags: [], isFavorite: false, projectId: null, courseId: null });
  await createReference(me, { key: "kingma2014", type: "article", title: "Adam", authors: [{ family: "Kingma", given: "D." }], year: 2014 });
  const before = await prisma.note.count({ where: { userId: me } });

  const mine = await readingContext(me, TEXT);
  assert.equal(mine.links["momentum"]?.id, note.id);
  assert.deepEqual(mine.unresolved, ["Nothing"]);
  assert.equal(mine.embeds["momentum"].status, "ok");
  assert.deepEqual(mine.references.map((r) => r.key), ["kingma2014"]);
  assert.equal(await prisma.note.count({ where: { userId: me } }), before);

  const theirs = await readingContext(other, TEXT);
  assert.deepEqual(theirs.links, { momentum: null, nothing: null });
  assert.equal(theirs.embeds["momentum"].status, "missing");
  assert.deepEqual(theirs.references, []);
  assert.ok(!JSON.stringify(theirs).includes("Private words"));
});

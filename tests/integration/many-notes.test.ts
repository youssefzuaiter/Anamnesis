/**
 * What only goes wrong with many notes (ROADMAP item 88), against a real Postgres: text search in two steps, links that wait
 * for a note whose title is a common word, and the lists that used to stop at a number without saying so.
 */
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { EMBEDDING_DIMENSIONS } from "@/lib/config";
import { findSimilarEntities } from "@/lib/vector";
import { getOutgoingLinks } from "@/repositories/link-repository";
import { listLiveNoteTitles, NEWEST_FIRST, searchNotesByText } from "@/repositories/note-repository";
import { createNote } from "@/services/note-service";
import { listDuplicates } from "@/services/duplicate-service";
import { MAX_COMPARED_NOTES } from "@/repositories/duplicate-repository";

const made: string[] = [];
async function newUser(): Promise<string> {
  const user = await prisma.user.create({ data: { email: `many-${randomUUID()}@test.local`, passwordHash: "x" } });
  made.push(user.id);
  return user.id;
}
after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
type Row = { title: string; content?: string; updatedAt?: Date; locked?: boolean; deletedAt?: Date };
const addMany = (userId: string, rows: Row[]) => prisma.note.createMany({ data: rows.map((row) => ({ userId, content: "", tags: [], ...row })) });
const fields = { tags: [], isFavorite: false, projectId: null, courseId: null };
const titles = async (userId: string, query: string, take = 5) => (await searchNotesByText(userId, query, take)).map((n) => n.title);

test("text search finds a note however old, and the newest matches come first", async () => {
  const me = await newUser();
  await addMany(me, Array.from({ length: NEWEST_FIRST + 10 }, (_, i) => ({ title: `Filler ${i}`, updatedAt: minutesAgo(i + 10) })));
  await addMany(me, [
    { title: "Oldest", content: "about mitochondria", updatedAt: minutesAgo(9000) },
    { title: "Older mitochondria", updatedAt: minutesAgo(8000) },
    { title: "New", content: "MITOCHONDRIA again", updatedAt: minutesAgo(1) },
  ]);
  assert.deepEqual(await titles(me, "mitochondria"), ["New", "Older mitochondria", "Oldest"]);
  assert.deepEqual(await titles(me, "mitochondria", 1), ["New"]);
  assert.deepEqual(await titles(me, "Filler", 3), ["Filler 0", "Filler 1", "Filler 2"]);
  assert.deepEqual(await titles(me, "nowhere at all"), []);
});

test("text search never shows another account's notes, the trash, or a locked note's stored text", async () => {
  const [me, other] = [await newUser(), await newUser()];
  await addMany(other, [{ title: "Theirs", content: "quokka" }]);
  await addMany(me, [
    { title: "Trashed", content: "quokka", deletedAt: new Date() },
    { title: "Locked", content: "quokka", locked: true },
    { title: "Locked quokka title", content: "zzz", locked: true },
    { title: "Mine", content: "a quokka" },
  ]);
  assert.deepEqual((await titles(me, "quokka")).sort(), ["Locked quokka title", "Mine"]);

  // When the newest notes alone fill the answer the second query never runs, so the first must be right by itself.
  await addMany(other, Array.from({ length: 5 }, () => ({ title: "Theirs", content: "quokka", updatedAt: minutesAgo(-60) })));
  await addMany(me, [
    { title: "Trashed", content: "quokka", deletedAt: new Date(), updatedAt: minutesAgo(-50) },
    { title: "Locked", content: "quokka", locked: true, updatedAt: minutesAgo(-40) },
    { title: "Mine, newest", content: "quokka", updatedAt: minutesAgo(-30) },
  ]);
  assert.deepEqual(await titles(me, "quokka", 1), ["Mine, newest"]);
});

test("text search takes %, _ and \\ as they are typed", async () => {
  const me = await newUser();
  await addMany(me, [{ title: "Sale", content: "100% off" }, { title: "Count", content: "1000 off" }, { title: "Code", content: "snake_case" }, { title: "Words", content: "snakeXcase" }]);
  assert.deepEqual(await titles(me, "100%"), ["Sale"]);
  assert.deepEqual(await titles(me, "snake_case"), ["Code"]);
  assert.deepEqual(await titles(me, "\\"), []);
});

test("text search folds case in Turkish and Arabic text as it did", async () => {
  const me = await newUser();
  await addMany(me, [{ title: "Gezi", content: "İstanbul ve ÇALIŞMA" }, { title: "درس", content: "الخلية الحية" }]);
  assert.deepEqual(await titles(me, "çalişma"), await prisma.note.findMany({ where: { userId: me, content: { contains: "çalişma", mode: "insensitive" } } }).then((r) => r.map((n) => n.title)));
  assert.deepEqual(await titles(me, "istanbul"), ["Gezi"]);
  assert.deepEqual(await titles(me, "الخلية"), ["درس"]);
});

test("a link that waited for a note opens it, even when many notes use the title as an ordinary word", async () => {
  const me = await newUser();
  await addMany(me, Array.from({ length: 80 }, (_, i) => ({ title: `Plain ${i}`, content: "The energy of a cell.", updatedAt: minutesAgo(i) })));
  const waiting = await prisma.note.create({ data: { userId: me, title: "Waiting", content: "See [[energy]] first.", tags: [], updatedAt: minutesAgo(5000) } });
  const spaced = await prisma.note.create({ data: { userId: me, title: "Spaced", content: "See [[  Energy#Units]].", tags: [], updatedAt: minutesAgo(5001) } });
  const energy = await createNote(me, { ...fields, title: "Energy", content: "Joules." });
  assert.deepEqual((await getOutgoingLinks(me, waiting.id)).map((n) => n.id), [energy.id]);
  assert.deepEqual((await getOutgoingLinks(me, spaced.id)).map((n) => n.id), [energy.id]);
});

test("a title with punctuation still wakes the link that waited for it", async () => {
  const me = await newUser();
  const waiting = await prisma.note.create({ data: { userId: me, title: "Waiting", content: "See [[C++ (intro) 50%]].", tags: [] } });
  const target = await createNote(me, { ...fields, title: "C++ (intro) 50%", content: "x" });
  assert.deepEqual((await getOutgoingLinks(me, waiting.id)).map((n) => n.id), [target.id]);
});

test("every live title is offered to the assistant, past 5,000", async () => {
  const me = await newUser();
  await addMany(me, Array.from({ length: 5_050 }, (_, i) => ({ title: `T${i}` })));
  assert.equal((await listLiveNoteTitles(me)).length, 5_050);
});

test("the duplicates page knows how many notes were not compared by meaning", async () => {
  const me = await newUser();
  await addMany(me, Array.from({ length: MAX_COMPARED_NOTES + 7 }, (_, i) => ({ title: `T${i}` })));
  assert.equal((await listDuplicates(me)).notCompared, 7);
  const small = await newUser();
  await addMany(small, [{ title: "One" }]);
  assert.equal((await listDuplicates(small)).notCompared, 0);
});

test("the closest of one kind are the same whether or not other kinds are asked for", async () => {
  const me = await newUser();
  const put = async (type: string, id: string, similarity: number) => {
    const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
    vector[0] = similarity;
    vector[1] = Math.sqrt(1 - similarity * similarity);
    await prisma.$executeRaw`INSERT INTO "WorkspaceEmbedding" ("id","userId","sourceType","sourceId","contentChunk","embedding") VALUES (${randomUUID()}, ${me}, ${type}, ${id}, 'c', ${`[${vector.join(",")}]`}::vector)`;
  };
  await put("note", "source", 1);
  for (let i = 0; i < 60; i++) await put("task", `task-${i}`, 0.95 - i / 1000);
  await put("note", "near", 0.8);
  await put("note", "nearer", 0.85);
  assert.deepEqual((await findSimilarEntities(me, "note", "source", 20, ["note"])).map((s) => s.sourceId), ["nearer", "near"], "sixty closer tasks do not push the notes out");
  assert.deepEqual((await findSimilarEntities(me, "note", "source", 3)).map((s) => s.sourceId), ["task-0", "task-1", "task-2"]);
});

test("the text indexes are there: Prisma dropped a hand-written one once", async () => {
  const rows = await prisma.$queryRaw<{ indexname: string }[]>`SELECT "indexname" FROM pg_indexes WHERE "tablename" = 'Note' AND "indexdef" LIKE '%gin_trgm_ops%'`;
  assert.deepEqual(rows.map((r) => r.indexname).sort(), ["Note_content_trgm_idx", "Note_title_trgm_idx"]);
});

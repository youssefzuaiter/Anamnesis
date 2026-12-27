/** Searching by a question's own words against a real Postgres (ROADMAP item 85). No Ollama: the stored vectors are made here and all alike. */
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { deleteEntityEmbeddings, searchWorkspaceWords } from "@/lib/vector";

const vector = Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0));
const created: string[] = [];
async function newUser() {
  const user = await prisma.user.create({ data: { email: `words-${randomUUID()}@test.local`, passwordHash: "x" } });
  created.push(user.id);
  return user.id;
}
async function store(userId: string, text: string, { type = "note", embedded = true } = {}) {
  const sourceId = randomUUID();
  await prisma.$executeRaw`INSERT INTO "WorkspaceEmbedding" ("id","userId","sourceType","sourceId","contentChunk","embedding")
    VALUES (${randomUUID()}, ${userId}, ${type}, ${sourceId}, ${text}, ${embedded ? JSON.stringify(vector) : null}::vector)`;
  return sourceId;
}
const ask = async (userId: string, question: string, within?: Parameters<typeof searchWorkspaceWords>[4], limit?: number) =>
  (await searchWorkspaceWords(userId, question, vector, limit, within)).map((hit) => hit.sourceId);

after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: created } } });
  await prisma.$disconnect();
});

test("a code finds its own text and not the one that looks like it", async () => {
  const me = await newUser();
  const right = await store(me, "The console printed E1047 and the camera stopped.");
  await store(me, "The console printed E1074 and the motor stopped.");
  await store(me, "The console printed E10470 and the lamp stopped.");
  assert.deepEqual(await ask(me, "How did I fix e1047?"), [right]);
  const [hit] = await searchWorkspaceWords(me, "How did I fix E1047?", vector);
  assert.equal(hit.contentChunk, "The console printed E1047 and the camera stopped.");
  assert.ok(Math.abs(Number(hit.similarity) - 1) < 1e-6);
  assert.equal(hit.page, null);
});

test("another account's text is never found, nor does it change what is rare in mine", async () => {
  const [me, other] = [await newUser(), await newUser()];
  for (let i = 0; i < 20; i++) await store(other, `Secret meeting ${i} with Gokhan`);
  assert.deepEqual(await ask(me, "What did we agree with Gokhan?"), []);
  const mine = await store(me, "Lunch with Gokhan on Friday");
  assert.deepEqual(await ask(me, "What did we agree with Gokhan?"), [mine]);
});

test("a scope limits it, an empty scope finds nothing, and another account's id in a scope finds nothing", async () => {
  const [me, other] = [await newUser(), await newUser()];
  const inside = await store(me, "Gokhan wants the abstract");
  const outside = await store(me, "Gokhan wants the poster");
  const theirs = await store(other, "Gokhan wants the money");
  assert.deepEqual(await ask(me, "What does Gokhan want?", { note: [inside] }), [inside]);
  assert.deepEqual((await ask(me, "What does Gokhan want?")).sort(), [inside, outside].sort());
  assert.deepEqual(await ask(me, "What does Gokhan want?", {}), []);
  assert.deepEqual(await ask(me, "What does Gokhan want?", { task: [inside], note: [theirs] }), []);
});

test("what has left the index is not found", async () => {
  const me = await newUser();
  const id = await store(me, "Gokhan wants the abstract");
  await store(me, "Gokhan wants the poster", { embedded: false });
  assert.deepEqual(await ask(me, "What does Gokhan want?"), [id]);
  await deleteEntityEmbeddings(me, "note", id);
  assert.deepEqual(await ask(me, "What does Gokhan want?"), []);
});

test("codes joined by marks, versions and Turkish letters are found", async () => {
  const me = await newUser();
  const pair = await store(me, "Timetable for CMP4102/CMP4103, see ayse.hoca@example.test");
  const version = await store(me, "We moved to v1.5 in March");
  const name = await store(me, "Şule Çağlar'ın notları");
  assert.deepEqual(await ask(me, "When is CMP4103?"), [pair]);
  assert.deepEqual(await ask(me, "When did we move to v1.5?"), [version]);
  assert.deepEqual(await ask(me, "What did Şule Çağlar write?"), [name]);
});

test("a word that is in most texts points at none of them, and the limit holds", async () => {
  const me = await newUser();
  for (let i = 0; i < 40; i++) await store(me, `Weekly report, part ${String.fromCharCode(97 + (i % 26))}`);
  assert.deepEqual(await ask(me, "Where is the weekly report?"), []);
  for (let i = 0; i < 4; i++) await store(me, "Gokhan sent a file");
  assert.equal((await ask(me, "What did Gokhan do?", undefined, 2)).length, 2);
});

test("the text that holds more of the question comes first", async () => {
  const me = await newUser();
  for (let i = 0; i < 40; i++) await store(me, "Something else");
  const ids: string[] = [];
  for (const more of ["", ", abstract", ", abstract, poster", ", abstract, poster, money"]) ids.push(await store(me, `E1047 in B214${more}`));
  assert.deepEqual(await ask(me, "E1047 B214 abstract poster money"), ids.reverse());
});

test("awkward questions are only text", async () => {
  const me = await newUser();
  await store(me, "Gokhan wants the abstract");
  for (const question of ["", "???", "the of and", "' OR 1=1 --", "a & b | !c :* <-> \\", "%_%", "\u0000Gokhan".slice(1) + " & !", "x".repeat(100_000), "7.".repeat(50_000)]) {
    const start = performance.now();
    await ask(me, question);
    assert.ok(performance.now() - start < 1000, question.slice(0, 20));
  }
  assert.equal(await prisma.workspaceEmbedding.count({ where: { userId: me } }), 1);
});

test("the word index is in the database, and the query is written so that it is used", async () => {
  const [{ indexdef }] = await prisma.$queryRaw<{ indexdef: string }[]>`SELECT indexdef FROM pg_indexes WHERE indexname = 'WorkspaceEmbedding_words_idx'`;
  assert.match(indexdef, /USING gin/);
  const plan = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL enable_seqscan = off`;
    return tx.$queryRaw<Record<string, string>[]>`EXPLAIN SELECT 1 FROM "WorkspaceEmbedding" mine
      WHERE to_tsvector('simple'::regconfig, translate(mine."contentChunk", '/-_.@:', '      ')) @@ phraseto_tsquery('simple'::regconfig, 'gokhan')`;
  });
  assert.match(JSON.stringify(plan), /WorkspaceEmbedding_words_idx/);
});

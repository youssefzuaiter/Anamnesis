/** Titles offered while a `[[link]]` is typed (ROADMAP item 80), against a real Postgres: whose they are, and which come first. */
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { MAX_TITLES, suggestTitles } from "@/services/link-title-service";

const made: string[] = [];
const newUser = async () => {
  const user = await prisma.user.create({ data: { email: `titles-${randomUUID()}@test.local`, passwordHash: "x" } });
  made.push(user.id);
  return user.id;
};
after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});

let clock = Date.UTC(2026, 0, 1);
/** Each note is edited a minute after the one before it. */
const note = async (userId: string, title: string, more: { deletedAt?: Date; locked?: boolean } = {}) =>
  (await prisma.note.create({ data: { userId, title, content: "", updatedAt: new Date((clock += 60_000)), ...more } })).id;
const titles = async (userId: string, query: string, except: string | null = null) => (await suggestTitles(userId, query, except)).map((n) => n.title);

test("only the caller's own live notes are offered, a locked one marked", async () => {
  const me = await newUser();
  const other = await newUser();
  await note(me, "Cell biology");
  await note(me, "Cell secrets", { locked: true });
  await note(me, "Cell trash", { deletedAt: new Date() });
  await note(other, "Cell of another account");
  const found = await suggestTitles(me, "cell", null);
  assert.deepEqual(found.map((n) => [n.title, n.locked]), [["Cell secrets", true], ["Cell biology", false]]);
  assert.deepEqual(Object.keys(found[0]).sort(), ["id", "locked", "title"], "nothing of the text is sent");
});

test("titles that start with the search come first, then the most recently edited", async () => {
  const me = await newUser();
  await note(me, "Bio basics");
  await note(me, "Bio lab");
  await note(me, "Cell biology");
  assert.deepEqual(await titles(me, "BIO"), ["Bio lab", "Bio basics", "Cell biology"]);
  assert.deepEqual(await titles(me, "  "), ["Cell biology", "Bio lab", "Bio basics"]);
});

test("the search is text, not a pattern", async () => {
  const me = await newUser();
  await note(me, "snake_case rules");
  await note(me, "snakeXcase rules");
  await note(me, "100% sure");
  await note(me, "back\\slash");
  assert.deepEqual(await titles(me, "snake_case"), ["snake_case rules"]);
  assert.deepEqual(await titles(me, "%"), ["100% sure"]);
  assert.deepEqual(await titles(me, "\\"), ["back\\slash"]);
});

test("not the note being written, not a title a link cannot hold, and a shared title once", async () => {
  const me = await newUser();
  const self = await note(me, "Plan");
  await note(me, "Plan [old]");
  await note(me, "Plan B");
  const newest = await note(me, "plan b");
  assert.deepEqual((await suggestTitles(me, "plan", self)).map((n) => n.id), [newest], "the one the link would open");
});

test("the list is short, and shared or unlinkable titles do not use up its places", async () => {
  const me = await newUser();
  for (let i = 0; i < MAX_TITLES + 2; i++) await note(me, `Topic ${i}`);
  for (let i = 0; i < 40; i++) await note(me, i % 2 ? "Topic same" : `Topic [${i}]`);
  const found = await titles(me, "topic");
  assert.equal(found.length, MAX_TITLES);
  assert.equal(new Set(found).size, MAX_TITLES);
});

/**
 * Notes that come back on a schedule (ROADMAP item 67) against a real Postgres. What must NOT happen: another account's note scheduled,
 * advanced or stopped; a trashed note shown; a schedule reset by asking twice; a note shown before its time; a due list that leaks.
 */
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/api-response";
import { LADDER_DAYS } from "@/lib/note-resurface";
import * as svc from "@/services/note-resurface-service";

const made: string[] = [];
const newUser = async () => {
  const user = await prisma.user.create({ data: { email: `resurf-${randomUUID()}@test.local`, passwordHash: "x" } });
  made.push(user.id);
  return user.id;
};
after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});
const note = (userId: string, title: string, extra: Record<string, unknown> = {}) => prisma.note.create({ data: { userId, title, content: "x", tags: [], ...extra } });
const refuses = (promise: Promise<unknown>) => assert.rejects(promise, (e) => e instanceof AppError && e.code === "RESOURCE_NOT_FOUND");
const T0 = new Date(2026, 11, 22, 9, 0, 0);
const plusDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

test("starting puts a note a day out; asking twice resets nothing; it is not due early", async () => {
  const u = await newUser();
  const n = await note(u, "Idea");
  await svc.startResurface(u, n.id, T0);
  assert.deepEqual((await svc.resurfaceStatus(u, n.id)).nextAt, plusDays(T0, 1));
  await svc.markSeen(u, n.id, plusDays(T0, 1)); // step 1
  await svc.startResurface(u, n.id, plusDays(T0, 2));
  assert.equal((await svc.resurfaceStatus(u, n.id)).step, 1);
  assert.equal((await svc.dueNotes(u, T0)).shown.length, 0);
  assert.equal((await svc.dueNotes(u, plusDays(T0, 1))).shown.length, 0, "it moved on after being seen");
});

test("Got it walks the ladder and stays on the last step; Tomorrow keeps the step", async () => {
  const u = await newUser();
  const n = await note(u, "Ladder");
  await svc.startResurface(u, n.id, T0);
  let now = plusDays(T0, 1);
  for (let i = 1; i < LADDER_DAYS.length; i++) {
    const r = await svc.markSeen(u, n.id, now);
    assert.equal(r.step, i);
    assert.deepEqual(r.nextAt, plusDays(now, LADDER_DAYS[i]));
    now = r.nextAt;
  }
  const last = await svc.markSeen(u, n.id, now);
  assert.equal(last.step, LADDER_DAYS.length - 1);
  await svc.snooze(u, n.id, now);
  const status = await svc.resurfaceStatus(u, n.id);
  assert.equal(status.step, LADDER_DAYS.length - 1);
  assert.deepEqual(status.nextAt, plusDays(now, 1));
});

test("the due list is the caller's live notes whose time has come, soonest first, capped with a count of the rest", async () => {
  const u = await newUser();
  const v = await newUser();
  const ids: string[] = [];
  for (let i = 0; i < 5; i++) {
    const n = await note(u, `Due ${i}`);
    await svc.startResurface(u, n.id, plusDays(T0, -10 + i));
    ids.push(n.id);
  }
  const trashed = await note(u, "Trashed", { deletedAt: new Date() });
  await prisma.noteResurface.create({ data: { userId: u, noteId: trashed.id, step: 0, nextAt: plusDays(T0, -30) } });
  const theirs = await note(v, "Theirs");
  await svc.startResurface(v, theirs.id, plusDays(T0, -30));
  const future = await note(u, "Future");
  await svc.startResurface(u, future.id, plusDays(T0, 5));

  const due = await svc.dueNotes(u, T0);
  assert.deepEqual(due.shown.map((d) => d.title), ["Due 0", "Due 1", "Due 2"]);
  assert.equal(due.more, 2);
  assert.ok(!due.shown.some((d) => d.noteId === trashed.id || d.noteId === theirs.id || d.noteId === future.id));
});

test("another account's note, a trashed note, a missing and a malformed id are one refusal and write nothing", async () => {
  const u = await newUser();
  const v = await newUser();
  const mine = await note(u, "Mine");
  const trashed = await note(u, "Trashed", { deletedAt: new Date() });
  for (const id of [mine.id, trashed.id, randomUUID(), "not-a-uuid", 42, null]) await refuses(svc.startResurface(v, id));
  assert.equal(await prisma.noteResurface.count({ where: { noteId: { in: [mine.id, trashed.id] } } }), 0);

  await svc.startResurface(u, mine.id, T0);
  await refuses(svc.markSeen(v, mine.id));
  await refuses(svc.snooze(v, mine.id));
  await svc.stopResurface(v, mine.id); // not the caller's: nothing happens, nothing is said
  assert.equal((await svc.resurfaceStatus(u, mine.id)).on, true);
  await refuses(svc.markSeen(u, (await note(u, "Never started")).id));
});

test("Stop removes the schedule and nothing else; a trashed note's schedule waits and returns on restore", async () => {
  const u = await newUser();
  const n = await note(u, "Keep");
  await svc.startResurface(u, n.id, plusDays(T0, -5));
  await prisma.note.update({ where: { id: n.id }, data: { deletedAt: new Date() } });
  assert.equal((await svc.dueNotes(u, T0)).shown.length, 0);
  await prisma.note.update({ where: { id: n.id }, data: { deletedAt: null } });
  assert.equal((await svc.dueNotes(u, T0)).shown.length, 1);
  await svc.stopResurface(u, n.id);
  assert.equal((await svc.resurfaceStatus(u, n.id)).on, false);
  assert.ok(await prisma.note.findUnique({ where: { id: n.id } }));
});

test("the repository itself will not move or stop another account's schedule, whatever the service checked before", async () => {
  const repo = await import("@/repositories/note-resurface-repository");
  const u = await newUser();
  const v = await newUser();
  const n = await note(u, "Direct");
  await svc.startResurface(u, n.id, T0);
  assert.equal(await repo.move(v, n.id, 5, plusDays(T0, 99)), false);
  await repo.stop(v, n.id);
  const row = await svc.resurfaceStatus(u, n.id);
  assert.equal(row.on, true);
  assert.equal(row.step, 0);
});

test("whether the open note is on a schedule is told only to its owner, for a live note", async () => {
  const u = await newUser();
  const n = await note(u, "Open");
  assert.deepEqual(await svc.resurfaceState(u, n.id), { on: false });
  await svc.startResurface(u, n.id);
  assert.deepEqual(await svc.resurfaceState(u, n.id), { on: true });
  const trashed = await note(u, "Gone", { deletedAt: new Date() });
  for (const [who, id] of [[await newUser(), n.id], [u, trashed.id], [u, randomUUID()], [u, "nope"], [u, { id: n.id }], [u, null]] as const) await refuses(svc.resurfaceState(who, id));
});

import "server-only";
import { prisma } from "@/lib/prisma";

/** Notes that come back on a schedule (ROADMAP item 67). Every query is scoped by `userId`; writes repeat the scope in the `where`. */

export type DueNote = { noteId: string; title: string; locked: boolean; step: number; nextAt: Date };

export async function getOne(userId: string, noteId: string): Promise<{ step: number; nextAt: Date } | null> {
  return prisma.noteResurface.findFirst({ where: { userId, noteId }, select: { step: true, nextAt: true } });
}

/** True when the note is the caller's own, live. */
export async function noteIsLive(userId: string, noteId: string): Promise<boolean> {
  return (await prisma.note.count({ where: { id: noteId, userId, deletedAt: null } })) === 1;
}

/** Starts a schedule. Starting twice keeps the first (nothing is reset). */
export async function start(userId: string, noteId: string, nextAt: Date): Promise<void> {
  await prisma.noteResurface.upsert({ where: { noteId }, create: { userId, noteId, step: 0, nextAt }, update: {} });
}

export async function move(userId: string, noteId: string, step: number, nextAt: Date): Promise<boolean> {
  return (await prisma.noteResurface.updateMany({ where: { userId, noteId }, data: { step, nextAt } })).count === 1;
}

export async function stop(userId: string, noteId: string): Promise<void> {
  await prisma.noteResurface.deleteMany({ where: { userId, noteId } });
}

/** The caller's live notes whose moment has come, soonest first. A trashed note waits (its row stays) and comes back with a restore. */
export async function listDue(userId: string, now: Date, limit: number): Promise<DueNote[]> {
  const rows = await prisma.noteResurface.findMany({
    where: { userId, nextAt: { lte: now }, note: { userId, deletedAt: null } },
    orderBy: { nextAt: "asc" },
    take: limit,
    select: { noteId: true, step: true, nextAt: true, note: { select: { title: true, locked: true } } },
  });
  return rows.map((row) => ({ noteId: row.noteId, title: row.note.title, locked: row.note.locked, step: row.step, nextAt: row.nextAt }));
}

/** The due notes among `ids`, soonest first. */
export async function listDueAmong(userId: string, ids: string[], now: Date, limit: number): Promise<{ noteId: string; title: string }[]> {
  const rows = await prisma.noteResurface.findMany({
    where: { userId, noteId: { in: ids }, nextAt: { lte: now }, note: { userId, deletedAt: null } },
    orderBy: { nextAt: "asc" },
    take: limit,
    select: { noteId: true, note: { select: { title: true } } },
  });
  return rows.map((row) => ({ noteId: row.noteId, title: row.note.title }));
}

/** When each of `ids` that is on a schedule next comes back. */
export async function listNextAmong(userId: string, ids: string[]): Promise<{ noteId: string; nextAt: Date }[]> {
  return prisma.noteResurface.findMany({ where: { userId, noteId: { in: ids } }, select: { noteId: true, nextAt: true } });
}

export function countDue(userId: string, now: Date): Promise<number> {
  return prisma.noteResurface.count({ where: { userId, nextAt: { lte: now }, note: { userId, deletedAt: null } } });
}

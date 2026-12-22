import "server-only";
import { prisma } from "@/lib/prisma";

/** Which file each note is kept in step with (ROADMAP item 66). Every query is scoped by `userId`; writes repeat the scope in the `where`. */

export type SyncNote = {
  id: string;
  title: string;
  content: string;
  tags: string[];
  isFavorite: boolean;
  locked: boolean;
  deletedAt: Date | null;
  projectId: string | null;
  courseId: string | null;
  updatedAt: Date;
};
const noteSelect = { id: true, title: true, content: true, tags: true, isFavorite: true, locked: true, deletedAt: true, projectId: true, courseId: true, updatedAt: true } as const;

export type SyncLink = { id: string; noteId: string; path: string; state: string };

export function listLinks(userId: string): Promise<SyncLink[]> {
  return prisma.noteSync.findMany({ where: { userId }, select: { id: true, noteId: true, path: true, state: true }, orderBy: { path: "asc" } });
}

export function countLinks(userId: string): Promise<number> {
  return prisma.noteSync.count({ where: { userId } });
}

/** True when a different account already holds links: one folder belongs to one account. */
export async function usedByAnotherAccount(userId: string): Promise<boolean> {
  return (await prisma.noteSync.count({ where: { userId: { not: userId } } })) > 0;
}

/** The accounts that have links, for the background run. */
export async function accountsWithLinks(): Promise<string[]> {
  const rows = await prisma.noteSync.findMany({ distinct: ["userId"], select: { userId: true } });
  return rows.map((row) => row.userId);
}

export function notesByIds(userId: string, ids: string[]): Promise<SyncNote[]> {
  return prisma.note.findMany({ where: { userId, id: { in: ids } }, select: noteSelect });
}

/** Live, unlocked notes that are not paired with a file. */
export function unlinkedLiveNotes(userId: string): Promise<SyncNote[]> {
  return prisma.note.findMany({ where: { userId, deletedAt: null, locked: false, folderSync: null }, select: noteSelect, orderBy: { updatedAt: "desc" } });
}

/** The titles of every live note, for the clash check on a note made from a file. */
export async function liveTitles(userId: string): Promise<string[]> {
  return (await prisma.note.findMany({ where: { userId, deletedAt: null }, select: { title: true } })).map((row) => row.title);
}

/** Pairs a note with a path (or moves its path). The note must be the caller's: checked in the same statement. */
export async function setLink(userId: string, noteId: string, path: string, state: string): Promise<boolean> {
  const owned = await prisma.note.count({ where: { id: noteId, userId } });
  if (owned !== 1) return false;
  await prisma.noteSync.upsert({
    where: { noteId },
    create: { userId, noteId, path, state },
    update: { path, state, syncedAt: new Date() },
  });
  return true;
}

export async function setState(userId: string, noteId: string, state: string): Promise<void> {
  await prisma.noteSync.updateMany({ where: { userId, noteId }, data: { state, syncedAt: new Date() } });
}

/** Stops syncing: removes every pairing. No note and no file is touched. */
export async function deleteLinks(userId: string): Promise<number> {
  return (await prisma.noteSync.deleteMany({ where: { userId } })).count;
}

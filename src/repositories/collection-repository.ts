import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { CollectionModel as Collection } from "@/generated/prisma/models";

/** Collections (ROADMAP item 62). Every query is scoped by `userId`; writes repeat the scope in the `where`. */

export function listCollections(userId: string): Promise<Collection[]> {
  return prisma.collection.findMany({ where: { userId }, orderBy: [{ createdAt: "asc" }, { name: "asc" }] });
}

export function countCollections(userId: string): Promise<number> {
  return prisma.collection.count({ where: { userId } });
}

export function getCollection(userId: string, id: string): Promise<Collection | null> {
  return prisma.collection.findFirst({ where: { id, userId } });
}

export type CollectionData = {
  name: string;
  view: string;
  tag: string | null;
  conditions: unknown;
  groupBy: string | null;
  dateBy: string | null;
  columns: string[];
};

export function createCollection(userId: string, data: CollectionData, views: unknown[] = []): Promise<Collection> {
  return prisma.collection.create({ data: { userId, ...data, conditions: data.conditions as Prisma.InputJsonValue, views: views as Prisma.InputJsonValue } });
}

/**
 * Changes the list of extra views. The row is locked while it is read and written, so two changes at once both stay. False when the
 * collection is not the caller's; whatever `change` throws rolls back and reaches the caller.
 */
export function changeViews(userId: string, id: string, change: (stored: unknown) => unknown[]): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ views: unknown }[]>`SELECT "views" FROM "Collection" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
    if (rows.length === 0) return false;
    const views = change(rows[0].views);
    await tx.collection.updateMany({ where: { id, userId }, data: { views: views as Prisma.InputJsonValue } });
    return true;
  });
}

export async function updateCollection(userId: string, id: string, data: CollectionData): Promise<boolean> {
  const result = await prisma.collection.updateMany({ where: { id, userId }, data: { ...data, conditions: data.conditions as Prisma.InputJsonValue } });
  return result.count === 1;
}

export async function deleteCollection(userId: string, id: string): Promise<boolean> {
  const result = await prisma.collection.deleteMany({ where: { id, userId } });
  return result.count === 1;
}

export type NoteForCollection = { id: string; title: string; tags: string[]; properties: unknown; locked: boolean; updatedAt: Date };

/** The caller's live notes, newest edit first, optionally with one tag. The properties are matched in code (they are JSON and few), so the read is capped. */
export function listNotesFor(userId: string, tag: string | null, limit: number): Promise<NoteForCollection[]> {
  return prisma.note.findMany({
    where: { userId, deletedAt: null, ...(tag ? { tags: { has: tag } } : {}) },
    select: { id: true, title: true, tags: true, properties: true, locked: true, updatedAt: true },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: limit,
  });
}

export type CardSource = { id: string; start: string; course: string | null; project: string | null };

/**
 * What a board card shows beyond its title, for the caller's own live notes among `ids`. Only the start of each text is read, because a
 * board can hold 2,000 notes; a locked note's text (ciphertext) is not read at all.
 */
export function listCardSources(userId: string, ids: string[]): Promise<CardSource[]> {
  return prisma.$queryRaw<CardSource[]>`
    SELECT n."id", CASE WHEN n."locked" THEN '' ELSE left(n."content", 600) END AS "start", c."code" AS "course", p."title" AS "project"
    FROM "Note" n
    LEFT JOIN "Course" c ON c."id" = n."courseId" AND c."userId" = n."userId" AND c."deletedAt" IS NULL
    LEFT JOIN "Project" p ON p."id" = n."projectId" AND p."userId" = n."userId" AND p."deletedAt" IS NULL
    WHERE n."userId" = ${userId} AND n."deletedAt" IS NULL AND n."id" = ANY(${ids}::text[])`;
}

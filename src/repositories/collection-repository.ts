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

export function createCollection(userId: string, data: CollectionData): Promise<Collection> {
  return prisma.collection.create({ data: { userId, ...data, conditions: data.conditions as Prisma.InputJsonValue } });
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

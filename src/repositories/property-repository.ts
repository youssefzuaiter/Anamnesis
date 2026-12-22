import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { PropertyDefinitionModel as PropertyDefinition } from "@/generated/prisma/models";

/** Typed note properties (ROADMAP item 61). Every query is scoped by `userId`; the caller's checks come first, these writes repeat the scope. */

export function listDefinitions(userId: string): Promise<PropertyDefinition[]> {
  return prisma.propertyDefinition.findMany({ where: { userId }, orderBy: [{ createdAt: "asc" }, { name: "asc" }] });
}

export function countDefinitions(userId: string): Promise<number> {
  return prisma.propertyDefinition.count({ where: { userId } });
}

export function getDefinition(userId: string, id: string): Promise<PropertyDefinition | null> {
  return prisma.propertyDefinition.findFirst({ where: { id, userId } });
}

export function createDefinition(userId: string, data: { name: string; type: string; options: string[] }): Promise<PropertyDefinition> {
  return prisma.propertyDefinition.create({ data: { userId, ...data } });
}

/** True for the unique-index violation on (userId, name): a second request for a name that now exists. */
export function isDuplicateName(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function setOptions(userId: string, id: string, options: string[]): Promise<boolean> {
  const result = await prisma.propertyDefinition.updateMany({ where: { id, userId }, data: { options } });
  return result.count === 1;
}

/** Removes the definition and its key from each of the account's notes, together. Returns false if the definition is not the caller's. */
export async function deleteDefinition(userId: string, id: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const def = await tx.propertyDefinition.findFirst({ where: { id, userId } });
    if (!def) return false;
    await tx.$executeRaw`UPDATE "Note" SET "properties" = "properties" - ${def.name}::text WHERE "userId" = ${userId} AND "properties" IS NOT NULL AND jsonb_exists("properties", ${def.name}::text)`;
    await tx.propertyDefinition.deleteMany({ where: { id, userId } });
    return true;
  });
}

export type NoteForProperties = { id: string; locked: boolean; properties: unknown };

export function getNoteForProperties(userId: string, noteId: string): Promise<NoteForProperties | null> {
  return prisma.note.findFirst({ where: { id: noteId, userId, deletedAt: null }, select: { id: true, locked: true, properties: true } });
}

/**
 * Sets or clears one key of a note's properties in a single statement, so two edits of different properties
 * at the same moment both stay. A locked or trashed note is not written (the caller has checked; the statement repeats it).
 */
export async function writeNoteProperty(userId: string, noteId: string, name: string, value: string | number | boolean | null): Promise<boolean> {
  const count =
    value === null
      ? await prisma.$executeRaw`UPDATE "Note" SET "properties" = "properties" - ${name}::text, "updatedAt" = now() WHERE "id" = ${noteId} AND "userId" = ${userId} AND "deletedAt" IS NULL AND "locked" = false AND "properties" IS NOT NULL`
      : await prisma.$executeRaw`UPDATE "Note" SET "properties" = jsonb_set(COALESCE("properties", '{}'::jsonb), ARRAY[${name}]::text[], ${JSON.stringify(value)}::jsonb, true), "updatedAt" = now() WHERE "id" = ${noteId} AND "userId" = ${userId} AND "deletedAt" IS NULL AND "locked" = false`;
  return count === 1;
}

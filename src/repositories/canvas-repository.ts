import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { CanvasModel as Canvas, CanvasCardModel as CanvasCard, CanvasLineModel as CanvasLine } from "@/generated/prisma/models";

/** Canvas (ROADMAP item 65). Every query is scoped by `userId`; a write repeats the scope (and the canvas) in its `where`. */

export type CanvasSummary = { id: string; name: string; updatedAt: Date; cards: number };

export async function listCanvases(userId: string): Promise<CanvasSummary[]> {
  const rows = await prisma.canvas.findMany({
    where: { userId },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    select: { id: true, name: true, updatedAt: true, _count: { select: { cards: true } } },
  });
  return rows.map((r) => ({ id: r.id, name: r.name, updatedAt: r.updatedAt, cards: r._count.cards }));
}

export const countCanvases = (userId: string): Promise<number> => prisma.canvas.count({ where: { userId } });
export const getCanvas = (userId: string, id: string): Promise<Canvas | null> => prisma.canvas.findFirst({ where: { id, userId } });
export const createCanvas = (userId: string, name: string): Promise<Canvas> => prisma.canvas.create({ data: { userId, name } });

export async function renameCanvas(userId: string, id: string, name: string): Promise<boolean> {
  return (await prisma.canvas.updateMany({ where: { id, userId }, data: { name } })).count === 1;
}

export async function deleteCanvas(userId: string, id: string): Promise<boolean> {
  return (await prisma.canvas.deleteMany({ where: { id, userId } })).count === 1;
}

export const listCards = (userId: string, canvasId: string): Promise<CanvasCard[]> =>
  prisma.canvasCard.findMany({ where: { userId, canvasId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
export const countCards = (userId: string, canvasId: string): Promise<number> => prisma.canvasCard.count({ where: { userId, canvasId } });
export const getCard = (userId: string, canvasId: string, id: string): Promise<CanvasCard | null> => prisma.canvasCard.findFirst({ where: { id, canvasId, userId } });

export type NewCard = { kind: string; refId: string | null; text: string | null; group?: string | null; x: number; y: number };
export const createCard = (userId: string, canvasId: string, data: NewCard): Promise<CanvasCard> =>
  prisma.canvasCard.create({ data: { userId, canvasId, kind: data.kind, refId: data.refId, text: data.text, group: data.group ?? null, x: data.x, y: data.y } });

export async function moveCard(userId: string, canvasId: string, id: string, x: number, y: number): Promise<boolean> {
  return (await prisma.canvasCard.updateMany({ where: { id, canvasId, userId }, data: { x, y } })).count === 1;
}
export async function setCardColor(userId: string, canvasId: string, id: string, color: string | null): Promise<boolean> {
  return (await prisma.canvasCard.updateMany({ where: { id, canvasId, userId }, data: { color } })).count === 1;
}

export async function setCardGroup(userId: string, canvasId: string, id: string, group: string | null): Promise<boolean> {
  return (await prisma.canvasCard.updateMany({ where: { id, canvasId, userId }, data: { group } })).count === 1;
}
export async function setCardText(userId: string, canvasId: string, id: string, text: string): Promise<boolean> {
  return (await prisma.canvasCard.updateMany({ where: { id, canvasId, userId, kind: "text" }, data: { text } })).count === 1;
}
export async function deleteCard(userId: string, canvasId: string, id: string): Promise<boolean> {
  return (await prisma.canvasCard.deleteMany({ where: { id, canvasId, userId } })).count === 1;
}

export const listLines = (userId: string, canvasId: string): Promise<CanvasLine[]> =>
  prisma.canvasLine.findMany({ where: { userId, canvasId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
export const countLines = (userId: string, canvasId: string): Promise<number> => prisma.canvasLine.count({ where: { userId, canvasId } });
export const getLine = (userId: string, canvasId: string, id: string): Promise<CanvasLine | null> => prisma.canvasLine.findFirst({ where: { id, canvasId, userId } });
export const findLine = (userId: string, canvasId: string, fromId: string, toId: string): Promise<CanvasLine | null> =>
  prisma.canvasLine.findFirst({ where: { userId, canvasId, fromId, toId } });
export const createLine = (userId: string, canvasId: string, fromId: string, toId: string, label: string): Promise<CanvasLine> =>
  prisma.canvasLine.create({ data: { userId, canvasId, fromId, toId, label } });
export async function setLineLabel(userId: string, canvasId: string, id: string, label: string): Promise<boolean> {
  return (await prisma.canvasLine.updateMany({ where: { id, canvasId, userId }, data: { label } })).count === 1;
}
export async function deleteLine(userId: string, canvasId: string, id: string): Promise<boolean> {
  return (await prisma.canvasLine.deleteMany({ where: { id, canvasId, userId } })).count === 1;
}

/** Several cards and their lines at once, or none of them: used by "add the notes this note links to". */
export function createCardsWithLines(
  userId: string,
  canvasId: string,
  from: string,
  cards: readonly { refId: string; x: number; y: number }[],
  label: string,
): Promise<void> {
  return prisma.$transaction(async (tx) => {
    for (const c of cards) {
      const card = await tx.canvasCard.create({ data: { userId, canvasId, kind: "note", refId: c.refId, text: null, group: null, x: c.x, y: c.y } });
      const [fromId, toId] = from <= card.id ? [from, card.id] : [card.id, from];
      await tx.canvasLine.create({ data: { userId, canvasId, fromId, toId, label } });
    }
  });
}

/**
 * Adds note cards chosen by `plan` from the cards on the board now. The board's row is locked while it is read and written, so the same
 * notes asked for twice at once are added once. Null when the board is not the caller's; whatever `plan` throws adds nothing.
 */
export function addNoteCards(userId: string, canvasId: string, plan: (cards: CanvasCard[]) => { refId: string; x: number; y: number }[]): Promise<string[] | null> {
  return prisma.$transaction(async (tx) => {
    const own = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Canvas" WHERE "id" = ${canvasId} AND "userId" = ${userId} FOR UPDATE`;
    if (own.length === 0) return null;
    const cards = plan(await tx.canvasCard.findMany({ where: { userId, canvasId } }));
    const now = Date.now();
    // A millisecond apart, so the list view keeps the collection's order.
    const rows = cards.map((c, i) => ({ id: randomUUID(), userId, canvasId, kind: "note", refId: c.refId, x: c.x, y: c.y, createdAt: new Date(now + i) }));
    if (rows.length > 0) await tx.canvasCard.createMany({ data: rows });
    return rows.map((r) => r.id);
  });
}

export async function deleteCards(userId: string, canvasId: string, ids: string[]): Promise<number> {
  return (await prisma.canvasCard.deleteMany({ where: { id: { in: ids }, canvasId, userId } })).count;
}

// --- what a card points at: every read is the caller's own ---------------------------------------------------------

export type NoteRef = { id: string; title: string; locked: boolean; trashed: boolean; excerpt: string | null };

/** Titles of the caller's notes, with a raw excerpt only where the note is not locked (a locked note's text is ciphertext and is never read here). */
export async function noteRefs(userId: string, ids: string[]): Promise<NoteRef[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.$queryRaw<{ id: string; title: string; locked: boolean; deletedAt: Date | null; head: string | null }[]>(Prisma.sql`
    SELECT "id", "title", "locked", "deletedAt", CASE WHEN "locked" THEN NULL ELSE left("content", 600) END AS "head"
    FROM "Note" WHERE "userId" = ${userId} AND "id" IN (${Prisma.join(ids)})`);
  return rows.map((r) => ({ id: r.id, title: r.title, locked: r.locked, trashed: r.deletedAt !== null, excerpt: r.head }));
}

export type TaskRef = { id: string; title: string; status: string; dueDate: Date | null; trashed: boolean };
export async function taskRefs(userId: string, ids: string[]): Promise<TaskRef[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.task.findMany({ where: { userId, id: { in: ids } }, select: { id: true, title: true, status: true, dueDate: true, deletedAt: true } });
  return rows.map((r) => ({ id: r.id, title: r.title, status: r.status, dueDate: r.dueDate, trashed: r.deletedAt !== null }));
}

export type ImageRef = { id: string; filename: string; mimeType: string; noteId: string };
export const imageRefs = (userId: string, ids: string[]): Promise<ImageRef[]> =>
  ids.length === 0
    ? Promise.resolve([])
    : prisma.attachment.findMany({ where: { userId, id: { in: ids }, mimeType: { startsWith: "image/" } }, select: { id: true, filename: true, mimeType: true, noteId: true } });

// --- pickers -------------------------------------------------------------------------------------------------------

const LIMIT = 20;
/** Matching is a literal substring (the title text goes in as a bound parameter and `%` and `_` are escaped). */
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export async function searchNotes(userId: string, query: string, exclude: string[]): Promise<{ id: string; title: string; locked: boolean }[]> {
  return prisma.$queryRaw(Prisma.sql`
    SELECT "id", "title", "locked" FROM "Note"
    WHERE "userId" = ${userId} AND "deletedAt" IS NULL
      AND ${exclude.length ? Prisma.sql`"id" NOT IN (${Prisma.join(exclude)})` : Prisma.sql`TRUE`}
      AND ${query ? Prisma.sql`"title" ILIKE ${like(query)} ESCAPE '\\'` : Prisma.sql`TRUE`}
    ORDER BY "updatedAt" DESC, "id" ASC LIMIT ${LIMIT}`);
}

export async function searchTasks(userId: string, query: string, exclude: string[]): Promise<{ id: string; title: string; status: string; dueDate: Date | null }[]> {
  return prisma.$queryRaw(Prisma.sql`
    SELECT "id", "title", "status", "dueDate" FROM "Task"
    WHERE "userId" = ${userId} AND "deletedAt" IS NULL AND "status" <> 'done'
      AND ${exclude.length ? Prisma.sql`"id" NOT IN (${Prisma.join(exclude)})` : Prisma.sql`TRUE`}
      AND ${query ? Prisma.sql`"title" ILIKE ${like(query)} ESCAPE '\\'` : Prisma.sql`TRUE`}
    ORDER BY "updatedAt" DESC, "id" ASC LIMIT ${LIMIT}`);
}

export async function searchImages(userId: string, query: string, exclude: string[]): Promise<{ id: string; filename: string; noteTitle: string }[]> {
  return prisma.$queryRaw(Prisma.sql`
    SELECT a."id", a."filename", n."title" AS "noteTitle" FROM "Attachment" a JOIN "Note" n ON n."id" = a."noteId"
    WHERE a."userId" = ${userId} AND n."userId" = ${userId} AND n."deletedAt" IS NULL AND a."mimeType" LIKE 'image/%'
      AND ${exclude.length ? Prisma.sql`a."id" NOT IN (${Prisma.join(exclude)})` : Prisma.sql`TRUE`}
      AND ${query ? Prisma.sql`a."filename" ILIKE ${like(query)} ESCAPE '\\'` : Prisma.sql`TRUE`}
    ORDER BY a."createdAt" DESC, a."id" ASC LIMIT ${LIMIT}`);
}

/** Notes (live, the caller's) that the given note links to, in the order the links were made. */
export async function linkedNoteIds(userId: string, noteId: string): Promise<{ id: string; title: string }[]> {
  return prisma.$queryRaw(Prisma.sql`
    SELECT n."id", n."title" FROM "EntityLink" l JOIN "Note" n ON n."id" = l."targetId"
    WHERE l."userId" = ${userId} AND l."sourceType" = 'note' AND l."sourceId" = ${noteId} AND l."targetType" = 'note'
      AND n."userId" = ${userId} AND n."deletedAt" IS NULL AND n."id" <> ${noteId}
    ORDER BY l."createdAt" ASC, n."id" ASC`);
}

/** Whether a live note / a live task / an image attachment is the caller's. */
export async function ownsNote(userId: string, id: string): Promise<{ locked: boolean } | null> {
  return prisma.note.findFirst({ where: { id, userId, deletedAt: null }, select: { locked: true } });
}
export async function ownsTask(userId: string, id: string): Promise<boolean> {
  return (await prisma.task.count({ where: { id, userId, deletedAt: null } })) === 1;
}
export async function ownsImage(userId: string, id: string): Promise<boolean> {
  return (await prisma.attachment.count({ where: { id, userId, mimeType: { startsWith: "image/" } } })) === 1;
}

import "server-only";
import { prisma } from "@/lib/prisma";
import { DAILY_TAG } from "@/lib/daily";
import { plainText } from "@/lib/plain-text";
import { likeContaining, linkOpening } from "@/lib/sql-text";
import type { NoteModel as Note } from "@/generated/prisma/models";

export type NoteSummary = Pick<
  Note,
  "id" | "title" | "tags" | "isFavorite" | "updatedAt" | "locked"
> & { excerpt: string };

export type NoteInput = {
  title: string;
  content: string;
  tags: string[];
  isFavorite: boolean;
  projectId: string | null;
  courseId: string | null;
};

const EXCERPT_LENGTH = 160;

function toSummary(
  note: Pick<Note, "id" | "title" | "tags" | "isFavorite" | "updatedAt" | "content" | "locked">,
): NoteSummary {
  // A locked note's content is ciphertext: no excerpt of it is ever made.
  const flattened = note.locked ? "" : plainText(note.content);
  return {
    id: note.id,
    title: note.title,
    tags: note.tags,
    isFavorite: note.isFavorite,
    updatedAt: note.updatedAt,
    locked: note.locked,
    excerpt:
      flattened.length > EXCERPT_LENGTH
        ? `${flattened.slice(0, EXCERPT_LENGTH).trimEnd()}…`
        : flattened,
  };
}

export async function listNotes(
  userId: string,
  options: {
    favoritesOnly?: boolean;
    tag?: string;
    take?: number;
    skip?: number;
  } = {},
): Promise<NoteSummary[]> {
  const notes = await prisma.note.findMany({
    where: {
      userId,
      deletedAt: null,
      ...(options.favoritesOnly ? { isFavorite: true } : {}),
      ...(options.tag ? { tags: { has: options.tag } } : {}),
    },
    orderBy: { updatedAt: "desc" },
    ...(options.take ? { take: options.take } : {}),
    ...(options.skip ? { skip: options.skip } : {}),
    select: {
      id: true,
      title: true,
      tags: true,
      isFavorite: true,
      updatedAt: true,
      content: true,
      locked: true,
    },
  });

  return notes.map(toSummary);
}

export async function findNotesByIds(
  userId: string,
  ids: string[],
): Promise<NoteSummary[]> {
  if (ids.length === 0) return [];

  const notes = await prisma.note.findMany({
    where: { userId, deletedAt: null, id: { in: ids } },
    select: {
      id: true,
      title: true,
      tags: true,
      isFavorite: true,
      updatedAt: true,
      content: true,
      locked: true,
    },
  });

  const byId = new Map(notes.map((note) => [note.id, toSummary(note)]));
  // Preserve the caller's ordering, which for search results is by relevance.
  return ids.flatMap((id) => {
    const note = byId.get(id);
    return note ? [note] : [];
  });
}

/** The whole text of these live notes, most recently edited first, for what must read them (a quiz). */
export async function listNoteTexts(
  userId: string,
  ids: string[],
  limit: number,
): Promise<{ id: string; title: string; content: string }[]> {
  if (ids.length === 0) return [];
  return prisma.note.findMany({
    where: { userId, deletedAt: null, locked: false, id: { in: ids } },
    select: { id: true, title: true, content: true },
    orderBy: { updatedAt: "desc" },
    take: limit,
  });
}

/**
 * Live notes whose title contains `text` (any case, read literally: `strpos`, so `%` and `_` are plain characters), those that
 * start with it first, then the most recently edited. An empty `text` matches every title.
 */
export async function findNoteTitles(
  userId: string,
  text: string,
  exceptId: string | null,
  take: number,
): Promise<{ id: string; title: string; locked: boolean }[]> {
  return prisma.$queryRaw<{ id: string; title: string; locked: boolean }[]>`
    SELECT "id", "title", "locked"
    FROM "Note"
    WHERE "userId" = ${userId}
      AND "deletedAt" IS NULL
      AND "id" IS DISTINCT FROM ${exceptId}
      AND strpos(lower("title"), lower(${text})) > 0
    ORDER BY (strpos(lower("title"), lower(${text})) = 1) DESC, "updatedAt" DESC, "id" ASC
    LIMIT ${take}`;
}

/** Every live note's id and title: what a `[[link]]` can resolve to, ambiguity included. */
export async function listNoteTitles(
  userId: string,
): Promise<{ id: string; title: string }[]> {
  return prisma.note.findMany({
    where: { userId, deletedAt: null },
    select: { id: true, title: true },
  });
}

/**
 * Live notes whose text contains `text`, in any case, most recently edited first. A
 * narrowing step only: the caller confirms each hit as a mention of whole words.
 *
 * Not Prisma's `contains`: that is an ILIKE and does not escape `%` or `_`, so a
 * title such as "snake_case rules" matched "snakeXcase rules" and look-alikes could
 * fill the `take` budget ahead of a real mention. `likeContaining` escapes them, and
 * an ILIKE is what the text index can answer.
 */
export async function listNotesContaining(
  userId: string,
  text: string,
  excludeIds: string[],
  take: number,
): Promise<{ id: string; title: string; content: string }[]> {
  if (text.trim() === "") return [];
  return prisma.$queryRaw<{ id: string; title: string; content: string }[]>`
    SELECT "id", "title", "content"
    FROM "Note"
    WHERE "userId" = ${userId}
      AND "deletedAt" IS NULL
      AND NOT "locked"
      AND NOT ("id" = ANY(${excludeIds}::text[]))
      AND "content" ILIKE ${likeContaining(text)}
    ORDER BY "updatedAt" DESC
    LIMIT ${take}`;
}

export async function getNote(
  userId: string,
  noteId: string,
): Promise<Note | null> {
  return prisma.note.findFirst({
    where: { id: noteId, userId, deletedAt: null },
  });
}

/**
 * The account's daily note for a day: the non-deleted note with that exact title
 * and the `daily` tag. If more than one exists (a rename leaves the old one, a
 * restore brings one back), the earliest wins, so opening never hides an older one.
 */
export async function findDailyNote(
  userId: string,
  title: string,
): Promise<Note | null> {
  return prisma.note.findFirst({
    where: { userId, deletedAt: null, title, tags: { has: DAILY_TAG } },
    orderBy: { createdAt: "asc" },
  });
}

export async function createNote(
  userId: string,
  input: NoteInput,
): Promise<Note> {
  return prisma.note.create({ data: { ...input, userId } });
}

export async function updateNote(
  userId: string,
  noteId: string,
  input: NoteInput,
  /** Write only if the note is still the one read at this time; null if it is not. */
  unchangedSince?: Date,
): Promise<Note | null> {
  // updateMany rather than update so the userId predicate is part of the write
  // itself; update() would match on id alone and only then check ownership.
  const { count } = await prisma.note.updateMany({
    where: { id: noteId, userId, deletedAt: null, updatedAt: unchangedSince },
    data: input,
  });
  if (count === 0) return null;
  return getNote(userId, noteId);
}

export async function softDeleteNote(
  userId: string,
  noteId: string,
): Promise<boolean> {
  const { count } = await prisma.note.updateMany({
    where: { id: noteId, userId, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  return count > 0;
}

export type DeletedNote = Pick<Note, "id" | "title" | "deletedAt">;

export async function listDeletedNotes(userId: string): Promise<DeletedNote[]> {
  return prisma.note.findMany({
    where: { userId, deletedAt: { not: null } },
    select: { id: true, title: true, deletedAt: true },
    orderBy: { deletedAt: "desc" },
  });
}

export async function restoreNote(
  userId: string,
  noteId: string,
): Promise<Note | null> {
  const { count } = await prisma.note.updateMany({
    where: { id: noteId, userId, deletedAt: { not: null } },
    data: { deletedAt: null },
  });
  if (count === 0) return null;
  return getNote(userId, noteId);
}

/** Permanent. Only ever called on a row that is already soft-deleted. */
export async function purgeNote(
  userId: string,
  noteId: string,
): Promise<boolean> {
  const { count } = await prisma.note.deleteMany({
    where: { id: noteId, userId, deletedAt: { not: null } },
  });
  return count > 0;
}

export async function listTags(userId: string): Promise<string[]> {
  const rows = await prisma.note.findMany({
    where: { userId, deletedAt: null },
    select: { tags: true },
  });
  return [...new Set(rows.flatMap((row) => row.tags))].sort((a, b) =>
    a.localeCompare(b),
  );
}

/** Snapshots taken before each save, newest first. */
export async function listVersions(
  userId: string,
  noteId: string,
  take = 20,
): Promise<{ id: string; title: string; createdAt: Date; length: number }[]> {
  const rows = await prisma.noteVersion.findMany({
    where: { userId, noteId },
    orderBy: { createdAt: "desc" },
    select: { id: true, title: true, createdAt: true, content: true },
    take,
  });
  return rows.map(({ content, ...row }) => ({ ...row, length: content.length }));
}

export async function getVersion(
  userId: string,
  versionId: string,
): Promise<{ noteId: string; title: string; content: string } | null> {
  return prisma.noteVersion.findFirst({
    where: { id: versionId, userId },
    select: { noteId: true, title: true, content: true },
  });
}

/** Keeps the most recent `keep` snapshots of a note and drops the rest. */
export async function snapshot(
  userId: string,
  note: Pick<Note, "id" | "title" | "content">,
  keep = 20,
): Promise<void> {
  await prisma.noteVersion.create({
    data: {
      userId,
      noteId: note.id,
      title: note.title,
      content: note.content,
    },
  });

  const stale = await prisma.noteVersion.findMany({
    where: { userId, noteId: note.id },
    orderBy: { createdAt: "desc" },
    skip: keep,
    select: { id: true },
  });
  if (stale.length > 0) {
    await prisma.noteVersion.deleteMany({
      where: { id: { in: stale.map((row) => row.id) } },
    });
  }
}

/** Total matching the same filters `listNotes` uses, for paging. */
export async function countNotes(
  userId: string,
  options: { favoritesOnly?: boolean; tag?: string } = {},
): Promise<number> {
  return prisma.note.count({
    where: {
      userId,
      deletedAt: null,
      ...(options.favoritesOnly ? { isFavorite: true } : {}),
      ...(options.tag ? { tags: { has: options.tag } } : {}),
    },
  });
}

/** Applies one change to many notes at once, scoped by userId in the write. */
export async function bulkUpdateNotes(
  userId: string,
  noteIds: string[],
  data: { courseId?: string | null; projectId?: string | null },
): Promise<number> {
  if (noteIds.length === 0) return 0;
  const { count } = await prisma.note.updateMany({
    where: { id: { in: noteIds }, userId, deletedAt: null },
    data,
  });
  return count;
}

export async function bulkAddTag(
  userId: string,
  noteIds: string[],
  tag: string,
): Promise<number> {
  const notes = await prisma.note.findMany({
    where: { id: { in: noteIds }, userId, deletedAt: null },
    select: { id: true, tags: true },
  });

  let changed = 0;
  for (const note of notes) {
    if (note.tags.includes(tag)) continue;
    await prisma.note.update({
      where: { id: note.id },
      data: { tags: [...note.tags, tag] },
    });
    changed++;
  }
  return changed;
}

export async function bulkSoftDelete(
  userId: string,
  noteIds: string[],
): Promise<string[]> {
  const owned = await prisma.note.findMany({
    where: { id: { in: noteIds }, userId, deletedAt: null },
    select: { id: true },
  });
  if (owned.length === 0) return [];

  await prisma.note.updateMany({
    where: { id: { in: owned.map((note) => note.id) }, userId },
    data: { deletedAt: new Date() },
  });
  return owned.map((note) => note.id);
}

/**
 * What a vault needs to name every note before it writes any: id, title and when it was last
 * changed, for the caller's live notes and nothing else (no text, so it stays small).
 */
export async function listVaultIdentities(
  userId: string,
): Promise<{ id: string; title: string; updatedAt: Date }[]> {
  return prisma.note.findMany({
    where: { userId, deletedAt: null },
    select: { id: true, title: true, updatedAt: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}

/**
 * Title and a hash of the text of each of the caller's live notes, for an import to tell "already
 * here" from "new". The hash is SHA-256 of the text with every line break an LF (notes saved
 * earlier hold CR LF), computed in the database so the text itself never travels: it is what
 * `contentHash` (lib/vault-import.ts) computes for the incoming side. All values are bound.
 */
export async function listImportIdentities(userId: string): Promise<{ title: string; hash: string }[]> {
  return prisma.$queryRaw<{ title: string; hash: string }[]>`
    SELECT "title",
           encode(sha256(convert_to(replace(replace("content", chr(13) || chr(10), chr(10)), chr(13), chr(10)), 'UTF8')), 'hex') AS "hash"
    FROM "Note"
    WHERE "userId" = ${userId} AND "deletedAt" IS NULL
  `;
}

/**
 * The caller's live notes whose title equals `key` once case and runs of spaces are folded (the
 * assistant's edits name a note by title). At most `take`, so the caller can tell one from several.
 */
export function findNotesByTitleKey(userId: string, key: string, take: number) {
  return prisma.$queryRaw<{ id: string; title: string; updatedAt: Date }[]>`
    SELECT "id", "title", "updatedAt" FROM "Note"
    WHERE "userId" = ${userId} AND "deletedAt" IS NULL
      AND lower(regexp_replace(btrim("title"), '[[:space:]]+', ' ', 'g')) = ${key}
    ORDER BY "updatedAt" DESC
    LIMIT ${take}`;
}

/** The caller's live notes' titles, every one, for finding a note a request names by title. */
export function listLiveNoteTitles(userId: string) {
  return prisma.note.findMany({ where: { userId, deletedAt: null }, select: { id: true, title: true, updatedAt: true } });
}

/** How many of the newest notes a text search reads before it asks the index. */
export const NEWEST_FIRST = 500;

/**
 * The caller's live notes that hold `query` in the title or the text, the most recently edited first. A locked note is found by its
 * title only: its text is ciphertext.
 *
 * In two steps, because each is slow where the other is fast. A common word is in thousands of notes, and the index would fetch all of
 * them to keep the newest five; but then the newest 500 notes already hold five. A rare word is not in those, and the index finds it at once.
 * The answer is the same either way: if `take` matches are among the newest notes, no older one can be ahead of them.
 */
export async function searchNotesByText(userId: string, query: string, take: number): Promise<{ id: string; title: string; tags: string[] }[]> {
  const pattern = likeContaining(query);
  const newest = await prisma.$queryRaw<{ id: string; title: string; tags: string[] }[]>`
    SELECT "id", "title", "tags" FROM (
      SELECT "id", "title", "tags", "content", "locked", "updatedAt" FROM "Note"
      WHERE "userId" = ${userId} AND "deletedAt" IS NULL
      ORDER BY "updatedAt" DESC, "id"
      LIMIT ${NEWEST_FIRST}
    ) AS newest
    WHERE "title" ILIKE ${pattern} OR (NOT "locked" AND "content" ILIKE ${pattern})
    ORDER BY "updatedAt" DESC, "id"
    LIMIT ${take}`;
  if (newest.length === take) return newest;

  return prisma.$queryRaw<{ id: string; title: string; tags: string[] }[]>`
    SELECT "id", "title", "tags" FROM "Note"
    WHERE "userId" = ${userId} AND "deletedAt" IS NULL
      AND ("title" ILIKE ${pattern} OR (NOT "locked" AND "content" ILIKE ${pattern}))
    ORDER BY "updatedAt" DESC, "id"
    LIMIT ${take}`;
}

/** The caller's live notes that write a link to `title`, the most recently edited first: whose links change when that title comes or goes. */
export async function listNotesLinkingTo(userId: string, title: string, exceptId: string, take: number): Promise<Note[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Note"
    WHERE "userId" = ${userId} AND "deletedAt" IS NULL AND "id" <> ${exceptId} AND NOT "locked"
      AND "content" ~* ${linkOpening(title)}
    ORDER BY "updatedAt" DESC
    LIMIT ${take}`;
  if (rows.length === 0) return [];
  return prisma.note.findMany({ where: { userId, id: { in: rows.map((row) => row.id) } } });
}


/**
 * Live notes last changed before `before`, oldest first, capped: the candidates the dashboard's revisit card picks
 * from (ROADMAP item 32). Only the fields the card shows are read.
 */
export async function listNotesChangedBefore(
  userId: string,
  before: Date,
  take: number,
): Promise<{ id: string; title: string; updatedAt: Date }[]> {
  return prisma.note.findMany({
    where: { userId, deletedAt: null, updatedAt: { lte: before } },
    select: { id: true, title: true, updatedAt: true },
    orderBy: { updatedAt: "asc" },
    take,
  });
}

/**
 * A course's live notes in the order they were written, with their text, for one
 * printed document. `take` bounds it; the caller asks for one more than it shows
 * to learn whether any were left out.
 */
export async function listCourseNotesForPrint(userId: string, courseId: string, take: number) {
  return prisma.note.findMany({
    // Never a locked note: its text is ciphertext, and printing it would print noise (or, once unlocked, a reader's plaintext).
    where: { userId, courseId, deletedAt: null, locked: false },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, title: true, content: true, tags: true, updatedAt: true },
    take,
  });
}

/** The caller's most recently edited live notes that belong to no course (an imported syllabus often does not yet), for choosing one to read. */
export async function listUncoursedNoteTitles(userId: string, take: number): Promise<{ id: string; title: string }[]> {
  return prisma.note.findMany({
    where: { userId, deletedAt: null, courseId: null },
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true },
    take,
  });
}

/**
 * Locks a live, unlocked note of the caller's: stores the envelope in place of the text and says so, in one write whose `where` is the ownership
 * and the state, so a second lock or another account's id changes nothing. Returns whether a row changed.
 */
export async function setLocked(userId: string, noteId: string, envelope: string): Promise<boolean> {
  const result = await prisma.note.updateMany({
    where: { id: noteId, userId, deletedAt: null, locked: false },
    data: { content: envelope, locked: true },
  });
  return result.count === 1;
}

/** Replaces a locked note's title and envelope (its key is the caller's business: this is only the write). */
export async function saveLockedContent(userId: string, noteId: string, fields: { title: string; envelope: string }): Promise<boolean> {
  const result = await prisma.note.updateMany({
    where: { id: noteId, userId, deletedAt: null, locked: true },
    data: { title: fields.title, content: fields.envelope },
  });
  return result.count === 1;
}

/** Takes the lock off: the text goes back in the column and the note is an ordinary one again. */
export async function setUnlocked(userId: string, noteId: string, plaintext: string): Promise<boolean> {
  const result = await prisma.note.updateMany({
    where: { id: noteId, userId, deletedAt: null, locked: true },
    data: { content: plaintext, locked: false },
  });
  return result.count === 1;
}

/** Every earlier version of a note, deleted: locking must not leave old plaintext behind in the history. */
export async function deleteVersionsOf(userId: string, noteId: string): Promise<number> {
  return (await prisma.noteVersion.deleteMany({ where: { userId, noteId } })).count;
}

/**
 * The notes an embed may show: the caller's own, not in the trash. `locked` is
 * returned so the service can refuse them; a locked note's `content` is only an
 * encrypted envelope, which the service never reads.
 */
export async function findNotesForEmbed(
  userId: string,
  ids: string[],
): Promise<{ id: string; title: string; content: string; locked: boolean }[]> {
  if (ids.length === 0) return [];
  return prisma.note.findMany({
    where: { userId, deletedAt: null, id: { in: ids } },
    select: { id: true, title: true, content: true, locked: true },
  });
}

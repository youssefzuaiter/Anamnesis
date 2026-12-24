import "server-only";
import { prisma } from "@/lib/prisma";
import { embedQuery } from "@/lib/ollama";
import {
  indexEntity,
  deleteEntityEmbeddings,
  searchWorkspaceVectors,
} from "@/lib/vector";
import { AppError } from "@/lib/api-response";
import * as noteRepository from "@/repositories/note-repository";
import { assertProjectOwned } from "@/services/project-service";
import { assertCourseOwned } from "@/services/course-service";
import { parseWikiLinks } from "@/lib/wiki-links";
import { fieldsOf, fingerprint } from "@/lib/note-draft";
import { normalizeLineBreaks } from "@/lib/note-text";
import { embeddableTextFor } from "@/services/embeddable-text";
import * as linkRepository from "@/repositories/link-repository";
import { resolveLinkTargets } from "@/services/embed-service";
import type { NoteInput, NoteSummary } from "@/repositories/note-repository";
import type { NoteModel as Note } from "@/generated/prisma/models";

export type NoteSearchResult = {
  mode: "semantic" | "keyword";
  notes: NoteSummary[];
};



/**
 * Keeps the note's vector index in step with its content. A note must never be
 * left with embeddings of superseded text, so a failed re-index clears the old
 * rows: the note then simply misses from semantic search until it is saved
 * again, which is recoverable in a way that serving stale chunks is not.
 */
export async function syncNoteIndex(userId: string, note: Note): Promise<void> {
  // A locked note's content is ciphertext: it is never embedded, and any vectors of an earlier plaintext are dropped.
  if (note.locked) {
    await deleteEntityEmbeddings(userId, "note", note.id).catch(() => {});
    return;
  }
  try {
    await indexEntity(userId, "note", note.id, embeddableTextFor.note(note), { pages: true });
  } catch (error) {
    console.error(`[WARN] Failed to index note ${note.id}:`, error);
    await deleteEntityEmbeddings(userId, "note", note.id).catch(() => {});
  }
}

export async function syncNoteLinks(userId: string, note: Note): Promise<void> {
  // A locked note's links would reveal what it says, so it has none going out (links into it are other notes' own).
  const raws = note.locked ? [] : parseWikiLinks(note.content);
  // `[[Note#Heading]]` and `![[Note]]` link to the note too, so they are backlinks like any other.
  const targets = raws.length > 0 ? await resolveLinkTargets(userId, raws) : new Map();
  await linkRepository.replaceOutgoingLinks(
    userId,
    note.id,
    [...targets.values()].flatMap((target) => (target ? [target.id] : [])),
  );
}

const MAX_REFERRERS = 50;

/**
 * A `[[Thesis outline]]` written before that note exists resolves to nothing, so
 * creating or renaming a note has to re-resolve everyone who mentions its title
 * — otherwise those links would stay broken until each referrer was edited by
 * hand.
 */
async function resyncReferrers(userId: string, title: string, skipId: string) {
  const trimmed = title.trim();
  if (!trimmed) return;

  const referrers = await prisma.note.findMany({
    where: {
      userId,
      deletedAt: null,
      id: { not: skipId },
      content: { contains: trimmed, mode: "insensitive" },
    },
    take: MAX_REFERRERS,
  });

  for (const referrer of referrers) {
    await syncNoteLinks(userId, referrer);
  }
}

export async function createNote(
  userId: string,
  input: NoteInput,
): Promise<Note> {
  await assertProjectOwned(userId, input.projectId);
  await assertCourseOwned(userId, input.courseId);
  const note = await noteRepository.createNote(userId, input);
  await syncNoteIndex(userId, note);
  await syncNoteLinks(userId, note);
  await resyncReferrers(userId, note.title, note.id);
  return note;
}

/**
 * `base` is the fingerprint of the version the person was editing. With it, a save over a version they have not seen is
 * refused (CONFLICT) and writes nothing. The app's own writes read the note just before and leave it out.
 */
export async function updateNote(
  userId: string,
  noteId: string,
  input: NoteInput,
  base?: string,
): Promise<Note> {
  await assertProjectOwned(userId, input.projectId);
  await assertCourseOwned(userId, input.courseId);

  const before = await noteRepository.getNote(userId, noteId);
  // The only way to change a locked note's text is through its key (note-lock-service); a plain save would overwrite ciphertext with text.
  if (before?.locked) throw new AppError("FORBIDDEN", "This note is locked. Unlock it to edit.");

  if (before && base !== undefined) {
    const stored = fingerprint(fieldsOf(before));
    // Saving what is already there is fine: the save arrived the first time and only its answer was lost.
    if (stored !== base && stored !== fingerprint(fieldsOf(input)))
      throw new AppError("CONFLICT", "This note was changed somewhere else. Nothing was saved.");
  }

  // Snapshot the outgoing text before it is overwritten. A save that changes
  // nothing is not worth a version, and the editor replaces content wholesale,
  // so this is the only thing standing between a bad paste and lost work. Line
  // breaks alone are not a change: notes saved before they were normalised hold
  // CR LF, and the same text now arrives as LF.
  if (
    before &&
    (normalizeLineBreaks(before.content) !== normalizeLineBreaks(input.content) ||
      before.title !== input.title)
  ) {
    await noteRepository.snapshot(userId, before);
  }

  const guard = base === undefined ? undefined : before?.updatedAt;
  const note = await noteRepository.updateNote(userId, noteId, input, guard);
  if (!note) {
    // Written to between the read above and this write: look again, and refuse if it is a different version now.
    if (guard && (await noteRepository.getNote(userId, noteId))) return updateNote(userId, noteId, input, base);
    throw new AppError("RESOURCE_NOT_FOUND", "That note no longer exists.");
  }

  await syncNoteIndex(userId, note);
  await syncNoteLinks(userId, note);

  // A rename changes who resolves to this note, under both the old and new title.
  if (before && before.title !== note.title) {
    await resyncReferrers(userId, before.title, note.id);
    await resyncReferrers(userId, note.title, note.id);
  }
  return note;
}

/**
 * Restores a snapshot by writing it back through `updateNote`, so the current
 * text is itself snapshotted first — restoring is undoable in turn, and the
 * index and links are resynced by the same path every other save uses.
 */
export async function restoreVersion(
  userId: string,
  versionId: string,
): Promise<Note> {
  const version = await noteRepository.getVersion(userId, versionId);
  if (!version) {
    throw new AppError("RESOURCE_NOT_FOUND", "That version no longer exists.");
  }

  const current = await noteRepository.getNote(userId, version.noteId);
  if (!current) {
    throw new AppError("RESOURCE_NOT_FOUND", "That note no longer exists.");
  }
  if (current.locked) throw new AppError("FORBIDDEN", "This note is locked, so it has no history to restore.");

  return updateNote(userId, version.noteId, {
    title: version.title,
    content: version.content,
    tags: current.tags,
    isFavorite: current.isFavorite,
    projectId: current.projectId,
    courseId: current.courseId,
  });
}

export async function deleteNote(userId: string, noteId: string): Promise<void> {
  const deleted = await noteRepository.softDeleteNote(userId, noteId);
  if (!deleted) {
    throw new AppError("RESOURCE_NOT_FOUND", "That note no longer exists.");
  }
  // Soft-deleted notes must leave the search index immediately, or the
  // assistant would keep citing content the user believes is gone.
  await deleteEntityEmbeddings(userId, "note", noteId);
  await linkRepository.deleteLinksFor(userId, noteId);
}

/**
 * Undoes `deleteNote`. Both halves of the delete have to be undone too: the
 * note is re-indexed so semantic search can see it again, and its links are
 * re-resolved in both directions — `[[Title]]` mentions written while it was
 * in the trash resolve to nothing, and stay broken unless referrers are resynced.
 */
export async function restoreNote(userId: string, noteId: string): Promise<Note> {
  const note = await noteRepository.restoreNote(userId, noteId);
  if (!note) {
    throw new AppError("RESOURCE_NOT_FOUND", "That note is not in the trash.");
  }

  await syncNoteIndex(userId, note);
  await syncNoteLinks(userId, note);
  await resyncReferrers(userId, note.title, note.id);
  return note;
}

export async function purgeNote(userId: string, noteId: string): Promise<void> {
  // Embeddings and links were already dropped when it was soft-deleted, so
  // nothing survives the row itself.
  const purged = await noteRepository.purgeNote(userId, noteId);
  if (!purged) {
    throw new AppError("RESOURCE_NOT_FOUND", "That note is not in the trash.");
  }
}

async function keywordSearch(
  userId: string,
  query: string,
): Promise<NoteSummary[]> {
  const matches = await prisma.note.findMany({
    where: {
      userId,
      deletedAt: null,
      OR: [
        { title: { contains: query, mode: "insensitive" } },
        // Never the text of a locked note: it is ciphertext, and matching it would be matching noise.
        { locked: false, content: { contains: query, mode: "insensitive" } },
      ],
    },
    orderBy: { updatedAt: "desc" },
    take: 20,
    select: { id: true },
  });
  return noteRepository.findNotesByIds(
    userId,
    matches.map((note) => note.id),
  );
}

export async function searchNotes(
  userId: string,
  query: string,
): Promise<NoteSearchResult> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { mode: "semantic", notes: await noteRepository.listNotes(userId) };
  }

  try {
    const hits = await searchWorkspaceVectors(
      userId,
      await embedQuery(trimmed),
      20,
      ["note"],
    );
    const orderedIds = [...new Set(hits.map((hit) => hit.sourceId))];
    return {
      mode: "semantic",
      notes: await noteRepository.findNotesByIds(userId, orderedIds),
    };
  } catch (error) {
    // Losing the model should degrade search, not remove it.
    console.error("[WARN] Semantic note search unavailable:", error);
    return { mode: "keyword", notes: await keywordSearch(userId, trimmed) };
  }
}

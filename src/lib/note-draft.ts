/**
 * Note text that has been typed but not saved, kept in the browser so a closed tab does not lose it (ROADMAP item 77).
 * Pure: the storage is passed in. `note-draft-store.ts` is the browser's side.
 *
 * One entry per note being edited, or per new note not yet created, under the account it belongs to. The text is not
 * encrypted, so a locked note must never get here (see "Drafts of unsaved text" in CLAUDE.md).
 */
export type DraftFields = {
  title: string;
  content: string;
  /** As typed: comma separated. */
  tags: string;
  isFavorite: boolean;
  projectId: string | null;
  courseId: string | null;
};

export type Draft = {
  fields: DraftFields;
  /** Fingerprint of the saved note this was typed over, to tell whether that note has changed since. */
  base: string;
  /** When it was last kept, in milliseconds. */
  at: number;
};

export type DraftStorage = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;

export const DRAFT_DAYS = 30;
/** The server keeps this many tags of a note and drops the rest. */
export const MAX_TAGS = 12;
const PREFIX = "anamnesis-draft:";
const NEW = "new-";
const DAY_MS = 86_400_000;

/** `place` is a note's id, or `new-<something unique>` for a note that does not exist yet. */
export function draftKey(owner: string, place: string): string {
  return `${PREFIX}${owner}:${place}`;
}

export function newPlace(unique: string): string {
  return `${NEW}${unique}`;
}

/** Tags the way they are stored: trimmed, lower case, once each, and no more than a note may have. */
export function parseTags(raw: string): string[] {
  return [...new Set(raw.split(",").map((tag) => tag.trim().toLowerCase()).filter(Boolean))].slice(0, MAX_TAGS);
}

/** A stored note as the form shows it. */
export function fieldsOf(note: Omit<DraftFields, "tags"> & { tags: string[] }): DraftFields {
  const { title, content, tags, isFavorite, projectId, courseId } = note;
  return { title, content, tags: tags.join(", "), isFavorite, projectId, courseId };
}

/** The fields the way the server stores them, so a stray space in the title is not an unsaved change. */
function parts(fields: DraftFields): [name: string, stored: unknown][] {
  return [
    ["title", fields.title.trim()],
    ["text", fields.content.replace(/\r\n?/g, "\n")],
    ["tags", parseTags(fields.tags)],
    ["favorite", fields.isFavorite],
    ["project", fields.projectId],
    ["course", fields.courseId],
  ];
}

function canonical(fields: DraftFields): string {
  return JSON.stringify(parts(fields).map(([, stored]) => stored));
}

/** Which fields differ, in the words the person knows them by. */
export function changedFields(a: DraftFields, b: DraftFields): string[] {
  const other = parts(b);
  return parts(a)
    .filter(([, stored], i) => JSON.stringify(stored) !== JSON.stringify(other[i][1]))
    .map(([name]) => name);
}

export function sameFields(a: DraftFields, b: DraftFields): boolean {
  return canonical(a) === canonical(b);
}

/** A short mark of the fields (two 32-bit FNV-1a runs and the length). It detects a change; it protects nothing. */
export function fingerprint(fields: DraftFields): string {
  const text = canonical(fields);
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x5bd1e995);
  }
  return `${text.length}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

const isId = (value: unknown): value is string | null => value === null || typeof value === "string";

/** Null for anything that is not a draft this version wrote: storage is editable by hand and by older releases. */
export function parseDraft(raw: string | null): Draft | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    const fields = value?.fields;
    if (value?.v !== 1 || !Number.isFinite(value.at) || typeof value.base !== "string" || !fields) return null;
    if (typeof fields.title !== "string" || typeof fields.content !== "string" || typeof fields.tags !== "string") return null;
    if (typeof fields.isFavorite !== "boolean" || !isId(fields.projectId) || !isId(fields.courseId)) return null;
    const { title, content, tags, isFavorite, projectId, courseId } = fields;
    return { fields: { title, content, tags, isFavorite, projectId, courseId }, base: value.base, at: value.at };
  } catch {
    return null;
  }
}

export function readDraft(storage: DraftStorage, key: string): Draft | null {
  return parseDraft(storage.getItem(key));
}

/** False when the browser would not store it (full, or storage is off); the caller has to tell the person. */
export function writeDraft(storage: DraftStorage, key: string, draft: Draft): boolean {
  try {
    storage.setItem(key, JSON.stringify({ v: 1, ...draft }));
    return true;
  } catch {
    return false;
  }
}

function draftKeys(storage: DraftStorage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(PREFIX)) keys.push(key);
  }
  return keys;
}

/** The latest new note this account began and never created, leaving out the one on screen. */
export function newestNewDraft(
  storage: DraftStorage,
  owner: string,
  except: string | null,
): { place: string; draft: Draft } | null {
  const mine = draftKey(owner, "");
  let newest: { place: string; draft: Draft } | null = null;
  for (const key of draftKeys(storage)) {
    const place = key.slice(mine.length);
    if (!key.startsWith(mine) || !place.startsWith(NEW) || place === except) continue;
    const draft = readDraft(storage, key);
    if (draft && (newest === null || draft.at > newest.draft.at)) newest = { place, draft };
  }
  return newest;
}

export function pruneDrafts(storage: DraftStorage, now: number): void {
  for (const key of draftKeys(storage)) {
    const draft = readDraft(storage, key);
    if (!draft || now - draft.at > DRAFT_DAYS * DAY_MS) storage.removeItem(key);
  }
}

/** For a note that was locked or deleted: its text must not stay behind in this browser, whichever account typed it. */
export function removeDraftsOf(storage: DraftStorage, place: string): void {
  for (const key of draftKeys(storage)) if (key.slice(key.indexOf(":", PREFIX.length) + 1) === place) storage.removeItem(key);
}

export function countDrafts(storage: DraftStorage): number {
  return draftKeys(storage).length;
}

export function clearDrafts(storage: DraftStorage): void {
  for (const key of draftKeys(storage)) storage.removeItem(key);
}

import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppError } from "@/lib/api-response";
import { MAX_EXTRA_VIEWS, checkView, cleanViewName, effectiveSpec, readStoredViews, type ExtraView } from "@/lib/collection-views";
import { plainText } from "@/lib/plain-text";
import { listDueAmong, listNextAmong } from "@/repositories/note-resurface-repository";
import { setNoteProperty } from "@/services/note-property-service";
import { createNote } from "@/services/note-service";
import { MAX_COLLECTIONS, MAX_COLLECTION_NAME, checkSpec, matches, missingProperties, readStoredSpec, type CollectionSpec } from "@/lib/collection";
import type { PropertyDefinitionLike } from "@/lib/note-properties";
import * as repo from "@/repositories/collection-repository";
import * as propertyRepo from "@/repositories/property-repository";

/** Notes read for one collection. A collection over more than this says so and shows the newest. */
export const COLLECTION_NOTE_LIMIT = 2000;

export type CollectionSummary = { id: string; name: string; view: CollectionSpec["view"] };
export type CollectionRow = { id: string; title: string; tags: string[]; properties: unknown; locked: boolean; updatedAt: Date };
export type CollectionRun = {
  id: string;
  spec: CollectionSpec;
  definitions: PropertyDefinitionLike[];
  rows: CollectionRow[];
  truncated: boolean;
  missing: string[];
  /** The collection as stored: its first view and its whole filter. `spec` is what is being shown. */
  saved: CollectionSpec;
  views: ExtraView[];
  /** The extra view on screen, or null for the first one. */
  active: string | null;
};
/** What the address may change about what is shown. None of it is saved. */
export type ShowOptions = { view?: unknown; group?: unknown; without?: number[] };

const NOT_FOUND = () => new AppError("RESOURCE_NOT_FOUND", "That collection no longer exists.");
const invalid = (message: string) => new AppError("VALIDATION_ERROR", message);

const toLike = (d: { name: string; type: string; options: string[] }): PropertyDefinitionLike => ({ name: d.name, type: d.type as PropertyDefinitionLike["type"], options: d.options });

async function definitionsOf(userId: string): Promise<PropertyDefinitionLike[]> {
  return (await propertyRepo.listDefinitions(userId)).map(toLike);
}

export async function listCollections(userId: string): Promise<CollectionSummary[]> {
  const rows = await repo.listCollections(userId);
  return rows.map((r) => ({ id: r.id, name: r.name, view: readStoredSpec(r).view }));
}

function checked(raw: unknown, defs: PropertyDefinitionLike[]): CollectionSpec {
  const result = checkSpec(raw, defs);
  if (!result.ok) throw invalid(result.message);
  return result.spec;
}

/** `rawViews` is only for a restore: each is checked like a new one, and one that does not fit is left out. */
export async function createCollection(userId: string, raw: unknown, rawViews: unknown[] = []): Promise<{ id: string }> {
  const defs = await definitionsOf(userId);
  const spec = checked(raw, defs);
  const views: ExtraView[] = [];
  for (const item of rawViews) {
    if (views.length >= MAX_EXTRA_VIEWS) break;
    const r = checkView(withoutId(item), defs);
    if (r.ok) views.push({ id: randomUUID(), ...r.value });
  }
  if ((await repo.countCollections(userId)) >= MAX_COLLECTIONS) throw invalid(`An account can have ${MAX_COLLECTIONS} collections. Delete one first.`);
  const row = await repo.createCollection(userId, spec, views);
  return { id: row.id };
}

export async function updateCollection(userId: string, id: unknown, raw: unknown): Promise<void> {
  if (typeof id !== "string") throw NOT_FOUND();
  const spec = checked(raw, await definitionsOf(userId));
  if (!(await repo.updateCollection(userId, id, spec))) throw NOT_FOUND();
}

export async function deleteCollection(userId: string, id: unknown): Promise<void> {
  if (typeof id !== "string" || !(await repo.deleteCollection(userId, id))) throw NOT_FOUND();
}

/** The stored spec, for the edit form. */
export async function getSpec(userId: string, id: unknown): Promise<{ id: string; spec: CollectionSpec }> {
  const row = typeof id === "string" ? await repo.getCollection(userId, id) : null;
  if (!row) throw NOT_FOUND();
  return { id: row.id, spec: readStoredSpec(row) };
}

export async function runCollection(userId: string, id: unknown, show: ShowOptions = {}): Promise<CollectionRun> {
  const row = typeof id === "string" ? await repo.getCollection(userId, id) : null;
  if (!row) throw NOT_FOUND();
  const saved = readStoredSpec(row);
  const definitions = await definitionsOf(userId);
  const views = readStoredViews(row.views);
  const chosen = effectiveSpec(saved, views, show.view);
  const spec = { ...chosen.spec };
  if (spec.view === "board" && definitions.some((d) => d.name === show.group && d.type === "select")) spec.groupBy = show.group as string;
  if (show.without?.length) spec.conditions = spec.conditions.filter((_, i) => !show.without!.includes(i));
  const missing = missingProperties(spec, definitions);
  const notes = await repo.listNotesFor(userId, spec.tag, COLLECTION_NOTE_LIMIT);
  const rows = missing.length > 0 && spec.conditions.some((c) => missing.includes(c.property)) ? [] : notes.filter((n) => matches(n, spec, definitions));
  return { id: row.id, spec, definitions, rows, truncated: notes.length >= COLLECTION_NOTE_LIMIT, missing, saved, views, active: chosen.active };
}

// --- more views of one collection (item 72) -------------------------------------------------------------------------------

const NO_VIEW = () => new AppError("RESOURCE_NOT_FOUND", "That view no longer exists.");
const withoutId = (raw: unknown): unknown => (raw !== null && typeof raw === "object" && !Array.isArray(raw) ? Object.fromEntries(Object.entries(raw).filter(([k]) => k !== "id")) : raw);

export async function addView(userId: string, id: unknown, raw: unknown): Promise<{ id: string }> {
  if (typeof id !== "string") throw NOT_FOUND();
  const result = checkView(raw, await definitionsOf(userId));
  if (!result.ok) throw (await repo.getCollection(userId, id)) ? invalid(result.message) : NOT_FOUND();
  const view: ExtraView = { id: randomUUID(), ...result.value };
  const found = await repo.changeViews(userId, id, (stored) => {
    const views = readStoredViews(stored);
    if (views.length >= MAX_EXTRA_VIEWS) throw invalid(`A collection can have ${MAX_EXTRA_VIEWS + 1} views. Remove one first.`);
    return [...views, view];
  });
  if (!found) throw NOT_FOUND();
  return { id: view.id };
}

async function changeView(userId: string, id: unknown, viewId: unknown, change: (view: ExtraView) => ExtraView | null): Promise<void> {
  if (typeof id !== "string") throw NOT_FOUND();
  const found = await repo.changeViews(userId, id, (stored) => {
    const views = readStoredViews(stored);
    if (!views.some((v) => v.id === viewId)) throw NO_VIEW();
    return views.flatMap((v) => (v.id === viewId ? (change(v) ?? []) : [v]));
  });
  if (!found) throw NOT_FOUND();
}

export async function renameView(userId: string, id: unknown, viewId: unknown, rawName: unknown): Promise<void> {
  const name = cleanViewName(rawName);
  if (name === null) throw invalid(`A view's name is 1 to ${MAX_COLLECTION_NAME} characters.`);
  await changeView(userId, id, viewId, (v) => ({ ...v, name }));
}

export async function removeView(userId: string, id: unknown, viewId: unknown): Promise<void> {
  await changeView(userId, id, viewId, () => null);
}

// --- what the board shows and makes ---------------------------------------------------------------------------------------

const CARD_EXCERPT = 120;
export type CardDetails = Record<string, { excerpt: string; place: string | null }>;

/** A short plain preview and the course or project of each note. A locked note's text is ciphertext, so it has no preview. */
export async function cardDetails(userId: string, ids: string[]): Promise<CardDetails> {
  if (ids.length === 0) return {};
  const out: CardDetails = {};
  for (const note of await repo.listCardSources(userId, ids)) {
    const text = plainText(note.start);
    out[note.id] = { excerpt: text.length > CARD_EXCERPT ? `${text.slice(0, CARD_EXCERPT).trimEnd()}…` : text, place: note.course ?? note.project };
  }
  return out;
}

/** The collection's notes that are due to come back (item 63), at most five. */
export async function dueInCollection(userId: string, ids: string[], now: Date = new Date()): Promise<{ noteId: string; title: string }[]> {
  return ids.length === 0 ? [] : listDueAmong(userId, ids, now, 5);
}

/** When each note comes back, for the table's column; a note with no schedule is absent. */
export async function revisitDates(userId: string, ids: string[]): Promise<Record<string, Date>> {
  if (ids.length === 0) return {};
  return Object.fromEntries((await listNextAmong(userId, ids)).map((r) => [r.noteId, r.nextAt]));
}

const newNote = z.strictObject({ title: z.string().trim().min(1, "Give the note a title.").max(200, "A title is at most 200 characters."), property: z.string(), option: z.string() });

/** A note made from a board column: the collection's tag and that column's option. `shown` is false when another condition keeps it out. */
export async function addNote(userId: string, id: unknown, raw: unknown): Promise<{ id: string; shown: boolean }> {
  const row = typeof id === "string" ? await repo.getCollection(userId, id) : null;
  if (!row) throw NOT_FOUND();
  const parsed = newNote.safeParse(raw);
  if (!parsed.success) throw invalid(parsed.error.issues[0]?.message ?? "Check the note and try again.");
  const { title, property, option } = parsed.data;
  const definitions = await definitionsOf(userId);
  const def = definitions.find((d) => d.name === property && d.type === "select");
  if (!def || !def.options.includes(option)) throw invalid("That column no longer exists.");
  const spec = readStoredSpec(row);
  const tags = spec.tag ? [spec.tag] : [];
  const note = await createNote(userId, { title, content: "", tags, isFavorite: false, projectId: null, courseId: null });
  await setNoteProperty(userId, note.id, def.name, option);
  return { id: note.id, shown: matches({ tags, properties: { [def.name]: option } }, spec, definitions) };
}

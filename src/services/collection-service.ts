import "server-only";
import { AppError } from "@/lib/api-response";
import { MAX_COLLECTIONS, checkSpec, matches, missingProperties, readStoredSpec, type CollectionSpec } from "@/lib/collection";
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
};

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

export async function createCollection(userId: string, raw: unknown): Promise<{ id: string }> {
  const spec = checked(raw, await definitionsOf(userId));
  if ((await repo.countCollections(userId)) >= MAX_COLLECTIONS) throw invalid(`An account can have ${MAX_COLLECTIONS} collections. Delete one first.`);
  const row = await repo.createCollection(userId, spec);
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

export async function runCollection(userId: string, id: unknown): Promise<CollectionRun> {
  const row = typeof id === "string" ? await repo.getCollection(userId, id) : null;
  if (!row) throw NOT_FOUND();
  const spec = readStoredSpec(row);
  const definitions = await definitionsOf(userId);
  const missing = missingProperties(spec, definitions);
  const notes = await repo.listNotesFor(userId, spec.tag, COLLECTION_NOTE_LIMIT);
  const rows = missing.length > 0 && spec.conditions.some((c) => missing.includes(c.property)) ? [] : notes.filter((n) => matches(n, spec, definitions));
  return { id: row.id, spec, definitions, rows, truncated: notes.length >= COLLECTION_NOTE_LIMIT, missing };
}

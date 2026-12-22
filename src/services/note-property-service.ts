import "server-only";
import { z } from "zod";
import { AppError } from "@/lib/api-response";
import {
  MAX_OPTIONS,
  MAX_PROPERTY_DEFINITIONS,
  PROPERTY_TYPES,
  checkDefinition,
  cleanOptions,
  normalisePropertyValue,
  readProperties,
  type PropertyType,
  type PropertyValue,
} from "@/lib/note-properties";
import * as repo from "@/repositories/property-repository";

export type PropertyDefinitionView = { id: string; name: string; type: PropertyType; options: string[] };

const toView = (row: { id: string; name: string; type: string; options: string[] }): PropertyDefinitionView => ({
  id: row.id,
  name: row.name,
  type: row.type as PropertyType,
  options: row.options,
});

const NOT_FOUND = () => new AppError("RESOURCE_NOT_FOUND", "That note or property no longer exists.");
const invalid = (message: string) => new AppError("VALIDATION_ERROR", message);

// Strict: a key the browser adds on its own (a user id, a created date) is a refusal, never ignored.
const DefinitionInput = z.strictObject({ name: z.unknown(), type: z.enum(PROPERTY_TYPES), options: z.unknown().optional() });

export async function listDefinitions(userId: string): Promise<PropertyDefinitionView[]> {
  return (await repo.listDefinitions(userId)).map(toView);
}

export async function createDefinition(userId: string, raw: unknown): Promise<PropertyDefinitionView> {
  const parsed = DefinitionInput.safeParse(raw);
  if (!parsed.success) throw invalid("That is not a property: it needs a name and one of the types.");
  const checked = checkDefinition(parsed.data);
  if (!checked.ok) throw invalid(checked.message);
  const { name, options } = checked;

  const existing = await repo.listDefinitions(userId);
  if (existing.length >= MAX_PROPERTY_DEFINITIONS) throw invalid(`An account can have ${MAX_PROPERTY_DEFINITIONS} properties. Remove one first.`);
  if (existing.some((d) => d.name.toLowerCase() === name.toLowerCase())) throw invalid("You already have a property with that name.");

  try {
    return toView(await repo.createDefinition(userId, { name, type: parsed.data.type, options }));
  } catch (error) {
    // Two requests for one name: the unique index lets the first win.
    if (repo.isDuplicateName(error)) throw invalid("You already have a property with that name.");
    throw error;
  }
}

export async function addOption(userId: string, definitionId: string, rawOption: unknown): Promise<void> {
  const def = typeof definitionId === "string" ? await repo.getDefinition(userId, definitionId).catch(() => null) : null;
  if (!def) throw NOT_FOUND();
  if (def.type !== "select") throw invalid("Only a select has options.");
  const merged = cleanOptions([...def.options, rawOption]);
  if (merged === null) throw invalid(`A select can have up to ${MAX_OPTIONS} different options of up to 40 characters.`);
  if (merged.length === def.options.length) throw invalid("That option already exists.");
  if (!(await repo.setOptions(userId, def.id, merged))) throw NOT_FOUND();
}

export async function deleteDefinition(userId: string, definitionId: string): Promise<void> {
  if (typeof definitionId !== "string" || !(await repo.deleteDefinition(userId, definitionId).catch(() => false))) throw NOT_FOUND();
}

/** One note's definitions and the values it holds (those still valid for their definition), for the note page. */
export async function noteProperties(userId: string, noteId: string): Promise<{ definitions: PropertyDefinitionView[]; values: { name: string; value: PropertyValue }[]; locked: boolean }> {
  const note = typeof noteId === "string" ? await repo.getNoteForProperties(userId, noteId).catch(() => null) : null;
  if (!note) throw NOT_FOUND();
  const definitions = await listDefinitions(userId);
  return { definitions, values: readProperties(note.properties, definitions), locked: note.locked };
}

/** Sets (or, with an empty value, clears) one property on one of the caller's notes. */
export async function setNoteProperty(userId: string, noteId: unknown, name: unknown, rawValue: unknown): Promise<void> {
  if (typeof noteId !== "string") throw invalid("Choose a note.");
  if (typeof name !== "string") throw invalid("Choose a property.");
  const note = await repo.getNoteForProperties(userId, noteId).catch(() => null);
  if (!note) throw NOT_FOUND();
  // A locked note's text is encrypted; its properties are plain data beside it, so they are read-only until it is unlocked and unlocked it is edited in place.
  if (note.locked) throw new AppError("FORBIDDEN", "This note is locked. Remove the lock to change its properties.");
  const def = (await repo.listDefinitions(userId)).find((d) => d.name === name);
  if (!def) throw NOT_FOUND();
  const result = normalisePropertyValue({ name: def.name, type: def.type as PropertyType, options: def.options }, rawValue);
  if (!result.ok) throw invalid(result.message);
  if (!(await repo.writeNoteProperty(userId, note.id, def.name, result.value))) throw NOT_FOUND();
}

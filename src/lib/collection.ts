// Collections (ROADMAP item 62): a saved filter over notes, shown as a table, a board or a week. Pure: no Prisma, no React.
// A collection stores only its filter and how to show it; nothing about a note is copied.

import {
  normalisePropertyValue,
  type PropertyDefinitionLike,
  type PropertyType,
  type PropertyValue,
} from "@/lib/note-properties";

export const VIEWS = ["table", "board", "week"] as const;
export type ViewKind = (typeof VIEWS)[number];
export const OPS = ["is", "is_not", "contains", "gt", "lt", "before", "after", "set", "not_set"] as const;
export type Op = (typeof OPS)[number];

export const MAX_CONDITIONS = 5;
export const MAX_COLLECTIONS = 30;
export const MAX_COLUMNS = 4;
export const MAX_COLLECTION_NAME = 60;
export const MAX_TAG = 50;
const MAX_CONTAINS = 100;

export const OPS_FOR: Readonly<Record<PropertyType, readonly Op[]>> = {
  text: ["contains", "is", "is_not", "set", "not_set"],
  number: ["is", "is_not", "gt", "lt", "set", "not_set"],
  date: ["is", "before", "after", "set", "not_set"],
  select: ["is", "is_not", "set", "not_set"],
  checkbox: ["is"],
  link: ["contains", "set", "not_set"],
};

export type Condition = { property: string; op: Op; value: PropertyValue | null };
export type CollectionSpec = {
  name: string;
  view: ViewKind;
  tag: string | null;
  conditions: Condition[];
  groupBy: string | null;
  dateBy: string | null;
  columns: string[];
};

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const sameKeys = (v: Record<string, unknown>, allowed: string[]) => Object.keys(v).every((k) => allowed.includes(k));
const byName = (defs: PropertyDefinitionLike[], name: string) => defs.find((d) => d.name.toLowerCase() === name.toLowerCase());

type Checked<T> = { ok: true; spec: T } | { ok: false; message: string };
const fail = (message: string): { ok: false; message: string } => ({ ok: false, message });

function checkCondition(raw: unknown, defs: PropertyDefinitionLike[]): Checked<Condition> {
  if (!isRecord(raw) || !sameKeys(raw, ["property", "op", "value"])) return fail("A condition needs a property, an operator and a value.");
  if (typeof raw.property !== "string" || typeof raw.op !== "string") return fail("A condition needs a property and an operator.");
  const def = byName(defs, raw.property);
  if (!def) return fail(`There is no property called "${raw.property}".`);
  const op = raw.op as Op;
  if (!(OPS_FOR[def.type as PropertyType] as readonly string[]).includes(op)) return fail(`"${def.name}" cannot be filtered that way.`);
  if (op === "set" || op === "not_set") {
    return raw.value === null || raw.value === undefined ? { ok: true, spec: { property: def.name, op, value: null } } : fail("That operator takes no value.");
  }
  if (op === "contains") {
    if (typeof raw.value !== "string") return fail("Contains needs some text.");
    const text = raw.value.trim();
    if (text === "" || text.length > MAX_CONTAINS || CONTROL.test(text)) return fail(`Contains needs 1 to ${MAX_CONTAINS} characters.`);
    return { ok: true, spec: { property: def.name, op, value: text } };
  }
  const value = normalisePropertyValue({ name: def.name, type: def.type as PropertyType, options: def.options }, raw.value);
  if (!value.ok || value.value === null) return fail(value.ok ? `"${def.name}" needs a value.` : value.message);
  return { ok: true, spec: { property: def.name, op, value: value.value } };
}

/** Everything a person can type into the collection form, checked against the account's properties. Nothing outside it is kept. */
export function checkSpec(raw: unknown, defs: PropertyDefinitionLike[]): Checked<CollectionSpec> {
  if (!isRecord(raw) || !sameKeys(raw, ["name", "view", "tag", "conditions", "groupBy", "dateBy", "columns"])) return fail("That is not a collection.");

  if (typeof raw.name !== "string" || CONTROL.test(raw.name)) return fail("A collection needs a name.");
  const name = cleanCollectionName(raw.name);
  if (name === null) return fail(`A collection name is 1 to ${MAX_COLLECTION_NAME} characters.`);

  if (typeof raw.view !== "string" || !(VIEWS as readonly string[]).includes(raw.view)) return fail("Choose a table, a board or a week.");
  const view = raw.view as ViewKind;

  let tag: string | null = null;
  if (raw.tag !== null && raw.tag !== undefined) {
    if (typeof raw.tag !== "string") return fail("A tag is text.");
    const t = raw.tag.trim().replace(/^#/, "").trim();
    if (t.length > MAX_TAG || CONTROL.test(t)) return fail(`A tag is at most ${MAX_TAG} characters.`);
    tag = t === "" ? null : t;
  }

  const rawConditions = raw.conditions ?? [];
  if (!Array.isArray(rawConditions) || rawConditions.length > MAX_CONDITIONS) return fail(`A collection can have at most ${MAX_CONDITIONS} conditions.`);
  const conditions: Condition[] = [];
  for (const item of rawConditions) {
    const c = checkCondition(item, defs);
    if (!c.ok) return c;
    conditions.push(c.spec);
  }

  let groupBy: string | null = null;
  if (view === "board") {
    const def = typeof raw.groupBy === "string" ? byName(defs, raw.groupBy) : undefined;
    if (!def || def.type !== "select") return fail("A board needs a select property to group by.");
    groupBy = def.name;
  }
  let dateBy: string | null = null;
  if (view === "week") {
    const def = typeof raw.dateBy === "string" ? byName(defs, raw.dateBy) : undefined;
    if (!def || def.type !== "date") return fail("A week needs a date property to place notes by.");
    dateBy = def.name;
  }

  const rawColumns = raw.columns ?? [];
  if (!Array.isArray(rawColumns)) return fail("Columns are a list of properties.");
  const columns: string[] = [];
  for (const item of rawColumns) {
    const def = typeof item === "string" ? byName(defs, item) : undefined;
    if (!def) return fail("A column must be one of your properties.");
    if (!columns.includes(def.name)) columns.push(def.name);
  }
  if (columns.length > MAX_COLUMNS) return fail(`A table can show at most ${MAX_COLUMNS} property columns.`);

  return { ok: true, spec: { name, view, tag, conditions, groupBy, dateBy, columns } };
}

/** A collection's name: spaces folded, 1 to 60 characters. Unlike a property's, it is never a key, so no word is reserved. */
function cleanCollectionName(raw: string): string | null {
  const name = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  return name.length >= 1 && name.length <= MAX_COLLECTION_NAME ? name : null;
}

/** A stored row read back for running. It was checked when written, but properties can be removed since, so this never rejects: it keeps what is well formed. */
export function readStoredSpec(row: { name: string; view: string; tag: unknown; conditions: unknown; groupBy: unknown; dateBy: unknown; columns: unknown }): CollectionSpec {
  const conditions: Condition[] = [];
  if (Array.isArray(row.conditions)) {
    for (const item of row.conditions) {
      if (conditions.length >= MAX_CONDITIONS) break;
      if (!isRecord(item) || typeof item.property !== "string" || typeof item.op !== "string" || !(OPS as readonly string[]).includes(item.op)) continue;
      conditions.push({ property: item.property, op: item.op as Op, value: (item.value ?? null) as PropertyValue | null });
    }
  }
  const columns = Array.isArray(row.columns) ? row.columns.filter((c): c is string => typeof c === "string").slice(0, MAX_COLUMNS) : [];
  return {
    name: row.name,
    view: (VIEWS as readonly string[]).includes(row.view) ? (row.view as ViewKind) : "table",
    tag: typeof row.tag === "string" ? row.tag : null,
    conditions,
    groupBy: typeof row.groupBy === "string" ? row.groupBy : null,
    dateBy: typeof row.dateBy === "string" ? row.dateBy : null,
    columns,
  };
}

// --- matching ------------------------------------------------------------------------------------------------------------

type HasProps = { tags: string[]; properties: unknown };

function valueOf(note: { properties: unknown }, def: PropertyDefinitionLike): PropertyValue | null {
  const stored = note.properties;
  if (!isRecord(stored) || !Object.prototype.hasOwnProperty.call(stored, def.name)) return null;
  const r = normalisePropertyValue(def, stored[def.name]);
  return r.ok ? r.value : null;
}

function satisfies(value: PropertyValue | null, def: PropertyDefinitionLike, c: Condition): boolean {
  switch (c.op) {
    case "set":
      return value !== null;
    case "not_set":
      return value === null;
    case "is":
      if (def.type === "checkbox") return (value === true) === c.value;
      if (value === null) return false;
      return typeof value === "string" && typeof c.value === "string" ? value.toLowerCase() === c.value.toLowerCase() : value === c.value;
    case "is_not":
      return !satisfies(value, def, { ...c, op: "is" });
    case "contains":
      return typeof value === "string" && typeof c.value === "string" && value.toLowerCase().includes(c.value.toLowerCase());
    case "gt":
      return typeof value === "number" && typeof c.value === "number" && value > c.value;
    case "lt":
      return typeof value === "number" && typeof c.value === "number" && value < c.value;
    case "before":
      return typeof value === "string" && typeof c.value === "string" && value < c.value;
    case "after":
      return typeof value === "string" && typeof c.value === "string" && value > c.value;
    default:
      return false;
  }
}

/** True when the note has the collection's tag and satisfies every condition. A condition on a removed property matches nothing. */
export function matches(note: HasProps, spec: CollectionSpec, defs: PropertyDefinitionLike[]): boolean {
  if (spec.tag !== null && !note.tags.includes(spec.tag)) return false;
  for (const c of spec.conditions) {
    const def = byName(defs, c.property);
    if (!def) return false;
    if (!satisfies(valueOf(note, def), def, c)) return false;
  }
  return true;
}

/** Properties the spec uses that the account no longer has: its filter can match nothing until they are fixed. */
export function missingProperties(spec: CollectionSpec, defs: PropertyDefinitionLike[]): string[] {
  const used = [...spec.conditions.map((c) => c.property), ...(spec.groupBy ? [spec.groupBy] : []), ...(spec.dateBy ? [spec.dateBy] : []), ...spec.columns];
  return [...new Set(used)].filter((name) => !byName(defs, name));
}

/** The value a note holds for one property, for a view to show. */
export function propertyValue(note: { properties: unknown }, def: PropertyDefinitionLike): PropertyValue | null {
  return valueOf(note, def);
}

// --- board ---------------------------------------------------------------------------------------------------------------

export function groupBoard<T extends { properties: unknown }>(rows: T[], def: PropertyDefinitionLike): { name: string; option: string | null; rows: T[] }[] {
  const columns = [...def.options.map((name) => ({ name, option: name as string | null, rows: [] as T[] })), { name: "No value", option: null as string | null, rows: [] as T[] }];
  for (const row of rows) {
    const v = valueOf(row, def);
    const hit = typeof v === "string" ? columns.find((c) => c.option !== null && c.option.toLowerCase() === v.toLowerCase()) : undefined;
    (hit ?? columns[columns.length - 1]).rows.push(row);
  }
  // A "No value" column with nothing in it is only noise.
  return columns[columns.length - 1].rows.length === 0 ? columns.slice(0, -1) : columns;
}

// --- week ----------------------------------------------------------------------------------------------------------------

function parseDay(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? d : null;
}
const dayText = (d: Date) => d.toISOString().slice(0, 10);

/** The Monday of the week holding this day (yyyy-mm-dd), or null if it is not a real day. */
export function weekStartOf(iso: string): string | null {
  const d = parseDay(iso);
  if (!d) return null;
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return dayText(d);
}

export function shiftWeek(start: string, weeks: number): string | null {
  const d = parseDay(start);
  if (!d) return null;
  d.setUTCDate(d.getUTCDate() + 7 * weeks);
  return dayText(d);
}

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function weekDays(start: string): { date: string; label: string }[] {
  const first = parseDay(start);
  if (!first) return [];
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(first);
    d.setUTCDate(first.getUTCDate() + i);
    return { date: dayText(d), label: `${WEEKDAY[d.getUTCDay()]} ${d.getUTCDate()}` };
  });
}

export function groupWeek<T extends { properties: unknown }>(rows: T[], def: PropertyDefinitionLike, start: string): { days: { date: string; label: string; rows: T[] }[]; undated: T[]; elsewhere: number } {
  const days = weekDays(start).map((d) => ({ ...d, rows: [] as T[] }));
  const undated: T[] = [];
  let elsewhere = 0;
  for (const row of rows) {
    const v = valueOf(row, def);
    if (typeof v !== "string") undated.push(row);
    else {
      const day = days.find((d) => d.date === v);
      if (day) day.rows.push(row);
      else elsewhere += 1;
    }
  }
  return { days, undated, elsewhere };
}

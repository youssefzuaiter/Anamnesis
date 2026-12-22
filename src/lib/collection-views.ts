// Several views of one collection (ROADMAP item 72). Pure: no Prisma, no React.
// The collection's own fields are its first view; the others are stored beside it as JSON. A view says how the notes are
// shown (a kind, what it groups or dates by, a table's columns), never which notes: the filter belongs to the collection.

import { MAX_CONDITIONS, VIEWS, checkSpec, groupBoard, propertyValue, type CollectionSpec, type Condition, type Op, type ViewKind } from "@/lib/collection";
import type { PropertyDefinitionLike, PropertyValue } from "@/lib/note-properties";
import { dueTone } from "@/lib/palette";

export const MAX_EXTRA_VIEWS = 7;
const MAX_STORED_COLUMNS = 4;

export type ViewInput = { name: string; view: ViewKind; groupBy: string | null; dateBy: string | null; columns: string[] };
export type ExtraView = ViewInput & { id: string };

type Checked<T> = { ok: true; value: T } | { ok: false; message: string };
const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const KEYS = ["name", "view", "groupBy", "dateBy", "columns"];

/** What a person can type for a view, held to the same rules as a collection. An id is made by the server, never accepted. */
export function checkView(raw: unknown, defs: PropertyDefinitionLike[]): Checked<ViewInput> {
  if (!isRecord(raw) || !Object.keys(raw).every((k) => KEYS.includes(k))) return { ok: false, message: "That is not a view." };
  const result = checkSpec({ ...raw, tag: null, conditions: [] }, defs);
  if (!result.ok) return { ok: false, message: result.message };
  const { name, view, groupBy, dateBy, columns } = result.spec;
  return { ok: true, value: { name, view, groupBy, dateBy, columns } };
}

/** A view's name alone, for a rename: the rules `checkView` holds a whole view to. */
export function cleanViewName(raw: unknown): string | null {
  const r = checkView({ name: raw, view: "table", groupBy: null, dateBy: null, columns: [] }, []);
  return r.ok ? r.value.name : null;
}

/** The stored list read back. It was checked when written, so this only drops what is malformed; it never throws. */
export function readStoredViews(raw: unknown): ExtraView[] {
  if (!Array.isArray(raw)) return [];
  const out: ExtraView[] = [];
  for (const v of raw) {
    if (out.length >= MAX_EXTRA_VIEWS) break;
    if (!isRecord(v) || typeof v.id !== "string" || typeof v.name !== "string" || !(VIEWS as readonly unknown[]).includes(v.view)) continue;
    if (out.some((o) => o.id === v.id)) continue;
    out.push({
      id: v.id,
      name: v.name,
      view: v.view as ViewKind,
      groupBy: typeof v.groupBy === "string" ? v.groupBy : null,
      dateBy: typeof v.dateBy === "string" ? v.dateBy : null,
      columns: Array.isArray(v.columns) ? v.columns.filter((c): c is string => typeof c === "string").slice(0, MAX_STORED_COLUMNS) : [],
    });
  }
  return out;
}

/** The collection as the chosen view shows it. `active` is null for the first view, which any unknown id also means. */
export function effectiveSpec(spec: CollectionSpec, extras: ExtraView[], id: unknown): { active: string | null; spec: CollectionSpec } {
  const found = typeof id === "string" ? extras.find((v) => v.id === id) : undefined;
  if (!found) return { active: null, spec };
  return { active: found.id, spec: { ...spec, view: found.view, groupBy: found.groupBy, dateBy: found.dateBy, columns: found.columns } };
}

/** How many notes hold each option, in the property's order, then "No value" if any do. */
export function statusCounts(rows: { properties: unknown }[], def: PropertyDefinitionLike): { name: string; count: number }[] {
  return groupBoard(rows, def).map((c) => ({ name: c.name, count: c.rows.length }));
}

// --- what a board card and the lines above the board say ------------------------------------------------------------------

type HasProperties = { properties: unknown };
const DEFAULT_CARD_PROPERTIES = 2;

/** The values a card shows: the view's chosen properties, or the note's first two that are set. Never the one it is grouped by. */
export function cardProperties(note: HasProperties, spec: CollectionSpec, defs: PropertyDefinitionLike[]): { def: PropertyDefinitionLike; value: PropertyValue }[] {
  const chosen = spec.columns.length > 0 ? spec.columns.flatMap((name) => defs.filter((d) => d.name === name)) : defs;
  const set = chosen.flatMap((def) => {
    const value = def.name === spec.groupBy ? null : propertyValue(note, def);
    return value === null ? [] : [{ def, value }];
  });
  return spec.columns.length > 0 ? set : set.slice(0, DEFAULT_CARD_PROPERTIES);
}

/** A board's last option is taken as its finish line. A note there is done, so its dates are never overdue. */
export function boardSummary(rows: HasProperties[], spec: CollectionSpec, defs: PropertyDefinitionLike[], today: string): { finish: string; finished: number; total: number; overdue: number } | null {
  const def = defs.find((d) => d.name === spec.groupBy && d.type === "select");
  const finish = def?.options.at(-1);
  if (!def || !finish) return null;
  let finished = 0;
  let overdue = 0;
  for (const row of rows) {
    if (propertyValue(row, def) === finish) finished += 1;
    else if (cardProperties(row, spec, defs).some((p) => p.def.type === "date" && dueTone(String(p.value), today) === "over")) overdue += 1;
  }
  return { finish, finished, total: rows.length, overdue };
}

/** `title`, or `p:<name>` for a date or number property (smallest first, empty ones last). Anything else keeps the order given. */
export function sortRows<T extends HasProperties & { title: string }>(rows: T[], sort: unknown, defs: PropertyDefinitionLike[]): T[] {
  if (sort === "title") return [...rows].sort((a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base" }));
  const def = typeof sort === "string" && sort.startsWith("p:") ? defs.find((d) => d.name === sort.slice(2) && (d.type === "date" || d.type === "number")) : undefined;
  if (!def) return rows;
  const keyed = rows.map((row) => ({ row, value: propertyValue(row, def) }));
  keyed.sort((a, b) => (a.value === null || b.value === null ? Number(a.value === null) - Number(b.value === null) : a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
  return keyed.map((k) => k.row);
}

export type Shown = { view?: string | null; group?: string | null; sort?: string | null; q?: string | null; without?: number[]; week?: string | null };

/** The address of a collection as shown. Nothing in it is saved. */
export function collectionHref(id: string, shown: Shown): string {
  const params = new URLSearchParams();
  for (const key of ["view", "group", "sort", "q", "week"] as const) if (shown[key]) params.set(key, shown[key]);
  if (shown.without?.length) params.set("without", [...shown.without].sort((a, b) => a - b).join(","));
  const text = params.toString();
  return `/collections/${id}${text ? `?${text}` : ""}`;
}

/** The places of the conditions switched off in the address. */
export function readWithout(raw: unknown): number[] {
  if (typeof raw !== "string") return [];
  return [...new Set(raw.split(",").filter((p) => /^\d$/.test(p)).map(Number))].filter((n) => n < MAX_CONDITIONS);
}

export const OP_LABEL: Record<Op, string> = {
  is: "is",
  is_not: "is not",
  contains: "contains",
  gt: "is greater than",
  lt: "is less than",
  before: "is before",
  after: "is after",
  set: "has a value",
  not_set: "is empty",
};

export function conditionText(c: Condition): string {
  if (typeof c.value === "boolean") return `${c.property} is ${c.value ? "checked" : "not checked"}`;
  return [c.property, OP_LABEL[c.op], c.value].filter((part) => part !== null).join(" ");
}

/** The list with one note's property changed, for showing a move before the server answers. */
export function moveRow<T extends HasProperties & { id: string }>(rows: T[], id: string, property: string, option: string | null): T[] {
  return rows.map((row) => {
    if (row.id !== id) return row;
    const rest = Object.fromEntries(Object.entries(isRecord(row.properties) ? row.properties : {}).filter(([k]) => k !== property));
    return { ...row, properties: option === null ? rest : { ...rest, [property]: option } };
  });
}

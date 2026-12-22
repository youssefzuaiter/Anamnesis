// Typed properties on a note (ROADMAP item 61). Pure: no Prisma, no React, so every rule is checked
// without a database. A property is defined once per account (a name, a type, and for a select its
// options) and a note holds a value for some of them, keyed by the property's name.

export const PROPERTY_TYPES = ["text", "number", "date", "select", "checkbox", "link"] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const MAX_PROPERTY_DEFINITIONS = 30;
export const MAX_NAME = 40;
export const MAX_OPTIONS = 20;
export const MAX_OPTION = 40;
export const MAX_TEXT = 500;
export const MAX_LINK = 2000;
const MAX_NUMBER = 1e12;

export type PropertyDefinitionLike = { name: string; type: PropertyType; options: string[] };
export type PropertyValue = string | number | boolean;

/**
 * Names the Markdown vault already uses for its own front matter, and names that would be unsafe as
 * an object key. A property written to a vault is a top-level key (Obsidian reads those), so it must
 * not collide with a key of ours, and no value from the browser may ever name `__proto__`.
 */
const RESERVED = new Set([
  "anamnesis", "title", "tags", "tag", "favorite", "course", "project", "attachments", "created", "updated",
  "__proto__", "constructor", "prototype", "tostring", "valueof", "hasownproperty",
]);

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/** The name as it will be stored, or null if it cannot be one. */
export function cleanPropertyName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  if (CONTROL.test(raw)) return null;
  const name = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (name.length < 1 || name.length > MAX_NAME) return null;
  if (RESERVED.has(name.toLowerCase())) return null;
  return name;
}

/** A select's options: trimmed, distinct ignoring case (first spelling kept), 1 to 20 of up to 40 characters. Null if unusable. */
export function cleanOptions(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string" || CONTROL.test(item)) return null;
    const option = item.normalize("NFC").replace(/\s+/g, " ").trim();
    if (option.length < 1 || option.length > MAX_OPTION) return null;
    const key = option.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(option);
    if (out.length > MAX_OPTIONS) return null;
  }
  return out.length >= 1 ? out : null;
}

/** A definition's name and options as they would be stored, or why it cannot be one. Shared by creating and by a restore's preview. */
export function checkDefinition(input: { name: unknown; type: unknown; options?: unknown }): { ok: true; name: string; type: PropertyType; options: string[] } | { ok: false; message: string } {
  if (typeof input.type !== "string" || !(PROPERTY_TYPES as readonly string[]).includes(input.type)) return { ok: false, message: "That is not a property type." };
  const type = input.type as PropertyType;
  const name = cleanPropertyName(input.name);
  if (name === null) return { ok: false, message: "A property name is 1 to 40 characters and cannot be one the note file already uses (title, tags, course, project, created, updated and so on)." };
  if (type !== "select") return { ok: true, name, type, options: [] };
  const options = cleanOptions(input.options);
  if (options === null) return { ok: false, message: `A select needs 1 to ${MAX_OPTIONS} different options of up to ${MAX_OPTION} characters.` };
  return { ok: true, name, type, options };
}

export type NormalisedValue = { ok: true; value: PropertyValue | null } | { ok: false; message: string };
const fail = (message: string): NormalisedValue => ({ ok: false, message });

function realDay(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** What a property may hold: the stored form of `raw` for this definition, `null` to clear it, or a reason it is refused. */
export function normalisePropertyValue(def: PropertyDefinitionLike, raw: unknown): NormalisedValue {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  switch (def.type) {
    case "text": {
      if (typeof raw !== "string") return fail("That is not text.");
      const text = raw.replace(/\r\n?/g, "\n").trim();
      if (text.length > MAX_TEXT) return fail(`Text can be at most ${MAX_TEXT} characters.`);
      return { ok: true, value: text === "" ? null : text };
    }
    case "number": {
      if (typeof raw === "string") {
        if (raw.trim() === "") return { ok: true, value: null };
        if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(raw.trim())) return fail("That is not a number.");
        const n = Number(raw);
        return Number.isFinite(n) && Math.abs(n) <= MAX_NUMBER ? { ok: true, value: n } : fail("That number is too large.");
      }
      if (typeof raw !== "number" || !Number.isFinite(raw) || Math.abs(raw) > MAX_NUMBER) return fail("That is not a usable number.");
      return { ok: true, value: raw };
    }
    case "date": {
      if (typeof raw !== "string") return fail("A date is written yyyy-mm-dd.");
      if (raw.trim() === "") return { ok: true, value: null };
      return realDay(raw.trim()) ? { ok: true, value: raw.trim() } : fail("That is not a real date (yyyy-mm-dd).");
    }
    case "select": {
      if (typeof raw !== "string") return fail("Choose one of the options.");
      if (raw.trim() === "") return { ok: true, value: null };
      const hit = def.options.find((option) => option.toLowerCase() === raw.trim().toLowerCase());
      return hit !== undefined ? { ok: true, value: hit } : fail("That is not one of the options.");
    }
    case "checkbox":
      return typeof raw === "boolean" ? { ok: true, value: raw } : fail("A checkbox is on or off.");
    case "link": {
      if (typeof raw !== "string") return fail("A link is a web address.");
      const text = raw.trim();
      if (text === "") return { ok: true, value: null };
      if (text.length > MAX_LINK) return fail(`A link can be at most ${MAX_LINK} characters.`);
      if (/\s/.test(text)) return fail("A web address has no spaces.");
      let url: URL;
      try {
        url = new URL(text);
      } catch {
        return fail("That is not a web address.");
      }
      return (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== "" ? { ok: true, value: text } : fail("A link must start with http:// or https://.");
    }
    default:
      return fail("That property has an unknown type.");
  }
}

/** A stored value read back through its definition (a value that no longer fits is treated as not set). */
function storedValue(def: PropertyDefinitionLike, raw: unknown): PropertyValue | null {
  const result = normalisePropertyValue(def, raw);
  return result.ok ? result.value : null;
}

/** The values a note holds, in the order the definitions are listed, dropping what is unknown or no longer fits. */
export function readProperties(stored: unknown, defs: PropertyDefinitionLike[]): { name: string; value: PropertyValue }[] {
  if (stored === null || typeof stored !== "object" || Array.isArray(stored)) return [];
  const out: { name: string; value: PropertyValue }[] = [];
  for (const def of defs) {
    if (!Object.prototype.hasOwnProperty.call(stored, def.name)) continue;
    const value = storedValue(def, (stored as Record<string, unknown>)[def.name]);
    if (value !== null) out.push({ name: def.name, value });
  }
  return out;
}

/** JSON is valid YAML for these values; U+0085, U+2028 and U+2029 are escaped because YAML 1.1 reads them as line breaks. */
function yamlScalar(value: unknown): string {
  return JSON.stringify(value).replace(/[\u0085\u2028\u2029]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/** `key: value` lines for a note's properties, at the top level of its front matter. A key that is not a plain word is quoted. */
export function propertyFrontMatter(stored: unknown, defs: PropertyDefinitionLike[]): string[] {
  return readProperties(stored, defs).map(({ name, value }) => {
    const key = /^[A-Za-z_][A-Za-z0-9_ -]*$/.test(name) && !/^(true|false|null|yes|no|on|off)$/i.test(name) && !name.endsWith(" ") ? name : yamlScalar(name);
    return `${key}: ${yamlScalar(value)}`;
  });
}

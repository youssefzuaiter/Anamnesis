// The words read from a photo or a scan (ROADMAP item 87). Pure: the reading itself is `text-reader.ts` and `ops/read-text.mjs`.

/** The most text kept for one photo. A full page of small print is about 5,000 characters. */
export const MAX_READ_TEXT = 20_000;
/** How long a new photo may be shown as "reading": the Mac's first reading after an update takes about 45 seconds. */
const READING_SECONDS = 120;

export type ReadAnswer = { pages: string[]; total: number };
export type ReadState = "reading" | "unread" | "failed" | "empty" | "read";

// Control characters (Postgres refuses NUL) and the marks that reverse the direction of the text after them.
const UNSAFE = /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;

export function cleanReadText(raw: string): string {
  const text = raw
    .slice(0, MAX_READ_TEXT * 2)
    .replace(/\r\n?/g, "\n")
    .replace(UNSAFE, "")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  // Never half of a character that takes two units.
  return text.slice(0, MAX_READ_TEXT).replace(/[\ud800-\udbff]$/, "");
}

/** The service's answer, or null when it is not one: it comes over the network. */
export function parseReadAnswer(value: unknown): ReadAnswer | null {
  if (typeof value !== "object" || value === null) return null;
  const { pages, total } = value as Record<string, unknown>;
  if (!Array.isArray(pages) || pages.length === 0 || !pages.every((page) => typeof page === "string")) return null;
  if (!Number.isInteger(total) || (total as number) < pages.length) return null;
  return { pages, total: total as number };
}

/** A scan as a note's text, with the page lines that `pdf-parse` writes, so its pages are cited like any PDF's. Null when no page has words. */
export function scannedText({ pages, total }: ReadAnswer): string | null {
  // A line of the scan that is itself a page line would be read as one.
  const cleaned = pages.map((page) => cleanReadText(page).replace(/^(\s*)-- (\d+ of \d+) --\s*$/gm, "$1- $2 -"));
  if (cleaned.every((page) => !page)) return null;
  const text = cleaned.map((page, i) => `${page}\n\n-- ${i + 1} of ${total} --`).join("\n\n");
  return pages.length < total ? `${text}\n\n[Only the first ${pages.length} of ${total} pages were read.]` : text;
}

/** `readAt` with no text is a reading that failed; an empty text is a photo with no words in it. */
export function readState(row: { readText: string | null; readAt: Date | null; createdAt: Date }, now: Date): ReadState {
  if (row.readText !== null) return row.readText ? "read" : "empty";
  if (row.readAt) return "failed";
  return now.getTime() - row.createdAt.getTime() < READING_SECONDS * 1000 ? "reading" : "unread";
}

/** What the Files tab shows of a file's words; null when there is nothing to say: not a photo, or not read and no reader to do it. */
export function photoWords(
  file: { mimeType: string; readText: string | null; readAt: Date | null; createdAt: Date },
  canRead: boolean,
  now = new Date(),
): { state: ReadState; text: string } | null {
  if (!file.mimeType.startsWith("image/")) return null;
  const state = readState(file, now);
  return canRead || file.readText !== null ? { state, text: file.readText ?? "" } : null;
}

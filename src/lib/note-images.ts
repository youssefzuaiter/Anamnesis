// Images pasted or dropped into a note's text (ROADMAP item 81): which files are taken, the Markdown written for one, and
// where it goes. Pure, so the editor and the server share it. The server decides again from the bytes.

import { MAX_ATTACHMENT_BYTES } from "@/lib/attachment-types";

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
export const NOT_AN_IMAGE = "Only PNG, JPEG, GIF and WebP images can go in the text. Attach other files under Files, below the note.";

type FileFacts = { name: string; type: string; size: number };

/**
 * Whether a paste is its files rather than its text. A spreadsheet or a word processor puts a picture of the words beside
 * them, and the words are what was copied; a file copied in the Finder comes with its own name as the text.
 */
export function takesFiles(files: { name: string }[], text: string): boolean {
  if (files.length === 0) return false;
  const names = new Set(files.map((file) => file.name));
  return text.split(/\r?\n/).every((line) => line.trim() === "" || names.has(line.trim()));
}

/** Why this file cannot go in the text, as a sentence, or null. Checked in the browser first so nothing is sent in vain. */
export function imageProblem(file: FileFacts): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return NOT_AN_IMAGE;
  if (file.size === 0) return "That image is empty.";
  if (file.size > MAX_ATTACHMENT_BYTES) return `That image is over the ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB limit.`;
  return null;
}

/** `![name](/api/attachments/id)`. Only letters, digits and plain punctuation of the name are kept, so a file name cannot write Markdown. */
export function imageMarkdown(filename: string, attachmentId: string): string {
  const name = filename
    .slice(0, 200)
    .replace(/\.[A-Za-z0-9]{1,5}$/, "")
    .replace(/[^\p{L}\p{M}\p{N}.,'-]+/gu, " ")
    .trim()
    .slice(0, 100);
  return `![${name === "" || name === "image" ? "Image" : name}](/api/attachments/${attachmentId})`;
}

/**
 * The text and caret once an upload is done. `before` is the text when it began and `at` the place then; `now` and `caret`
 * are the present ones, since a person goes on typing. The place is known while the text on one side of it is unchanged;
 * if both sides changed the image goes at the end, never into the middle of other words.
 */
export function insertAfterUpload(input: { before: string; at: number; now: string; caret: number; markdown: string }): { text: string; caret: number } {
  const { before, at, now, caret, markdown } = input;
  const after = before.slice(at);
  let place = now.length;
  let gap = "";
  if (at > 0 && now.startsWith(before.slice(0, at))) place = at;
  else if (after !== "" && now.endsWith(after)) place = now.length - after.length;
  else if (at === 0) place = 0;
  else if (now.trim() !== "") gap = "\n\n";
  const added = gap + markdown;
  return { text: now.slice(0, place) + added + now.slice(place), caret: caret >= place && gap === "" ? caret + added.length : caret };
}

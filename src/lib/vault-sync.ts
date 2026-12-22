// Keeping a folder of Markdown files in step with the notes (ROADMAP item 66). Pure: no Prisma, no filesystem. The service reads and
// writes; every decision about what to do with a pair (a note and its file) is made here, so it can be tested without a disk.
//
// A pair is compared with the state both held the last time they agreed (a three-way comparison), never by file dates: a date says
// "something changed", the saved state says who changed it, and when both changed nothing is written.

import { createHash } from "node:crypto";
import { normalizeLineBreaks } from "@/lib/note-text";
import { parseNoteFile } from "@/lib/vault-import";
import { safeStem, yaml } from "@/lib/vault";

export const SYNC = {
  /** A folder with more files than this is not scanned at all: it is a sign the wrong folder was mounted. */
  maxFiles: 5000,
  /** Created, changed or written in one run; the rest wait for the next one, which carries on because a run never repeats itself. */
  maxChangesPerRun: 500,
  maxDepth: 6,
  maxFileBytes: 524_288,
};

export type Fields = { title: string; content: string; tags: string[]; favorite: boolean };

const fold = (text: string) => text.normalize("NFC");

/** What a note and a file have to agree on. Line breaks, Unicode form and the case of a tag are not differences. */
export function stateOf(fields: Fields): string {
  return createHash("sha256")
    .update(
      JSON.stringify([fold(fields.title), normalizeLineBreaks(fields.content), fields.tags.map((tag) => fold(tag).toLowerCase()), fields.favorite]),
      "utf8",
    )
    .digest("hex");
}

/** A note as a file: a small front matter block this app reads back (title, tags, favourite), a blank line, the text as stored. */
export function syncFileText(fields: Fields): string {
  const lines = ["---", "anamnesis: 1", `title: ${yaml(fields.title)}`];
  if (fields.tags.length > 0) lines.push(`tags: ${yaml(fields.tags)}`);
  if (fields.favorite) lines.push("favorite: true");
  lines.push("---", "");
  return `${lines.join("\n")}\n${fields.content}`;
}

export type FileRead = { fields: Fields; ours: boolean; extras: boolean } | { skip: string };

/**
 * A file's fields. Another tool's note has its title from its file name and no marker; what it does not say about tags and the
 * favourite mark is taken from `fallback` (the note it is paired with), so a plain Obsidian file never "removes" a tag.
 * `extras` is true when the file carries properties this app has no place for (a status, a course, attachments): such a file is
 * never rewritten by the app, because a rewrite would drop them.
 */
export function readSyncFile(path: string, raw: string, fallback: { tags: string[]; favorite: boolean }): FileRead {
  const parsed = parseNoteFile(path, raw);
  if ("skip" in parsed) return parsed;
  const extras = parsed.course !== null || parsed.project !== null || parsed.attachments.length > 0 || parsed.droppedProperties.length > 0;
  return {
    fields: {
      title: parsed.title,
      content: parsed.content,
      tags: parsed.ours || parsed.tags.length > 0 ? parsed.tags : fallback.tags,
      favorite: parsed.ours ? parsed.favorite : fallback.favorite,
    },
    ours: parsed.ours,
    extras,
  };
}

export type Decision = "none" | "adopt-state" | "pull" | "push" | "restore-file" | "conflict" | "blocked" | "skip-trashed" | "skip-locked";

/**
 * What to do with a note that is paired with a file path. `link.state` is what both held when they last agreed; `file` is null when the
 * file is gone.
 *
 * - a locked note is never read or written, and a trashed one is left alone (its file stays; restoring the note brings it back into step);
 * - a file that is gone is written again from the note, since nothing is ever deleted on either side;
 * - only the file changed: the note takes it (`pull`, through a normal save, so History keeps the old text);
 * - only the note changed: the file takes it (`push`), unless the file has properties the app cannot hold (`blocked`);
 * - both changed to different things: `conflict`, nothing is written; both changed to the same thing: `adopt-state`, only the record is updated.
 */
export function decideLinked(input: {
  link: { state: string };
  note: { state: string; trashed: boolean; locked: boolean };
  file: { state: string; extras: boolean } | null;
}): Decision {
  const { link, note, file } = input;
  if (note.locked) return "skip-locked";
  if (note.trashed) return "skip-trashed";
  if (file === null) return "restore-file";
  const noteChanged = note.state !== link.state;
  const fileChanged = file.state !== link.state;
  if (!noteChanged && !fileChanged) return "none";
  if (noteChanged && fileChanged) return note.state === file.state ? "adopt-state" : "conflict";
  if (fileChanged) return "pull";
  return file.extras ? "blocked" : "push";
}

const CONTROL = /\p{Cc}/u;
const DRIVE = /^[A-Za-z]:$/;

/** Why a path is not one this app will read or write inside the folder, or null. A relative `.md` path of plain names, nothing hidden. */
export function relPathProblem(path: string): string | null {
  if (path.length === 0 || path.length > 1000) return "The path is empty or too long.";
  if (path.includes("\\")) return "The path has a backslash.";
  const parts = path.split("/");
  if (parts.length > SYNC.maxDepth + 1) return "The path is nested too deeply.";
  for (const [i, part] of parts.entries()) {
    if (part === "" || part === "." || part === "..") return "The path is not a plain relative path.";
    if (CONTROL.test(part)) return "The path has a control character.";
    if (part.startsWith(".")) return "Hidden files and folders are left alone.";
    if (i === 0 && DRIVE.test(part)) return "The path starts with a drive letter.";
    if (Buffer.byteLength(part) > 200) return "A name in the path is too long.";
  }
  if (!parts[parts.length - 1].toLowerCase().endsWith(".md") || parts[parts.length - 1].length < 4) return "Only .md files are read.";
  return null;
}

/** The file name for a new note: its title made safe for a disk, numbered if the name is taken (names are compared case-insensitively). */
export function newFilePath(title: string, taken: Set<string>): string {
  const key = (name: string) => fold(name).toLowerCase();
  let name = `${safeStem(title)}.md`;
  for (let n = 2; taken.has(key(name)); n++) name = `${safeStem(title, 170)} (${n}).md`;
  taken.add(key(name));
  return name;
}

export type SyncAction =
  | "note-created"
  | "note-updated"
  | "file-created"
  | "file-updated"
  | "file-restored"
  | "linked"
  | "moved"
  | "conflict"
  | "blocked"
  | "clash"
  | "skipped-trashed"
  | "skipped-locked"
  | "skipped-file"
  | "unwritable";

export type SyncItem = { action: SyncAction; path: string; title: string; reason?: string };

export const SYNC_ACTION_WORDS: Record<SyncAction, string> = {
  "note-created": "New note from a file",
  "note-updated": "Note updated from its file",
  "file-created": "New file from a note",
  "file-updated": "File updated from its note",
  "file-restored": "File written again (it was gone)",
  linked: "Matched an existing note",
  moved: "File moved: link followed it",
  conflict: "Changed on both sides: nothing written",
  blocked: "Changed in the app, but the file has properties the app cannot hold: not rewritten",
  clash: "Another note already has this title: not imported",
  "skipped-trashed": "Note is in the trash: left alone",
  "skipped-locked": "Note is locked: left alone",
  "skipped-file": "File skipped",
  unwritable: "Cannot be written faithfully: skipped",
};

export type SyncReport = {
  apply: boolean;
  /** One count per action, plus files and notes already in step. */
  counts: Record<SyncAction, number> & { unchanged: number; deferred: number };
  /** The first 100 things that need a look or will change, in order. */
  items: SyncItem[];
  linked: number;
};

export const SYNC_REPORT_ITEMS = 100;

export function emptyCounts(): SyncReport["counts"] {
  return {
    "note-created": 0,
    "note-updated": 0,
    "file-created": 0,
    "file-updated": 0,
    "file-restored": 0,
    linked: 0,
    moved: 0,
    conflict: 0,
    blocked: 0,
    clash: 0,
    "skipped-trashed": 0,
    "skipped-locked": 0,
    "skipped-file": 0,
    unwritable: 0,
    unchanged: 0,
    deferred: 0,
  };
}

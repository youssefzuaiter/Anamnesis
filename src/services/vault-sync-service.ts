import "server-only";
import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, realpath, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { AppError } from "@/lib/api-response";
import { normalizeTitle } from "@/lib/wiki-links";
import {
  SYNC,
  SYNC_REPORT_ITEMS,
  decideLinked,
  emptyCounts,
  newFilePath,
  readSyncFile,
  relPathProblem,
  stateOf,
  syncFileText,
  type Fields,
  type SyncAction,
  type SyncReport,
} from "@/lib/vault-sync";
import * as repo from "@/repositories/note-sync-repository";
import type { SyncNote } from "@/repositories/note-sync-repository";
import * as noteService from "@/services/note-service";

/*
 * Keeps a folder of Markdown files in step with the notes (ROADMAP item 66). The folder is named by the server's environment, never by a
 * request: a person cannot make the app read or write anywhere else. Nothing is ever deleted on either side, a locked note is never read or
 * written, and when both sides changed nothing is written. `apply: false` runs every decision and writes nothing, so a preview is exactly
 * what a run does.
 */

const MAX_BYTES_READ_PER_RUN = 100 * 1024 * 1024;
const decoder = new TextDecoder("utf-8", { fatal: true });

export function syncFolder(env: Record<string, string | undefined> = process.env): string | null {
  const dir = env.OBSIDIAN_SYNC_DIR?.trim();
  return dir ? dir : null;
}

async function openRoot(): Promise<string> {
  const dir = syncFolder();
  if (!dir) throw new AppError("VALIDATION_ERROR", "No sync folder is set up on this server (OBSIDIAN_SYNC_DIR).");
  if (!path.isAbsolute(dir)) throw new AppError("VALIDATION_ERROR", "The sync folder must be an absolute path.");
  try {
    const root = await realpath(dir);
    if (!(await stat(root)).isDirectory()) throw new Error("not a directory");
    return root;
  } catch {
    throw new AppError("VALIDATION_ERROR", "The sync folder cannot be opened. Check that it exists and is shared with the app.");
  }
}

/** Every `.md` file under the folder as a relative path: no links followed, nothing hidden, bounded. */
async function scan(root: string): Promise<{ files: Map<string, number>; skipped: number }> {
  const files = new Map<string, number>();
  let skipped = 0;
  async function walk(dir: string, rel: string, depth: number): Promise<void> {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const name = entry.name;
      const childRel = rel === "" ? name : `${rel}/${name}`;
      if (name.startsWith(".") || entry.isSymbolicLink()) {
        skipped++;
        continue;
      }
      if (entry.isDirectory()) {
        if (depth < SYNC.maxDepth) await walk(path.join(dir, name), childRel, depth + 1);
        else skipped++;
      } else if (entry.isFile() && name.toLowerCase().endsWith(".md")) {
        if (relPathProblem(childRel) !== null) {
          skipped++;
          continue;
        }
        if (files.size >= SYNC.maxFiles) throw new AppError("VALIDATION_ERROR", `The folder holds more than ${SYNC.maxFiles} Markdown files. Is it the right folder?`);
        files.set(childRel, 0);
      }
    }
  }
  await walk(root, "", 0);
  return { files, skipped };
}

type Read = { text: string; size: number } | { skip: string };

async function readSafe(root: string, rel: string): Promise<Read> {
  if (relPathProblem(rel) !== null) return { skip: "Not a path the app reads." };
  const full = path.join(root, rel);
  try {
    // O_NOFOLLOW: a file swapped for a link between the scan and now is refused, not followed.
    const handle = await open(full, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const info = await handle.stat();
      if (!info.isFile()) return { skip: "Not a regular file." };
      if (info.size > SYNC.maxFileBytes) return { skip: "The file is larger than 512 KB." };
      const real = await realpath(full);
      if (!real.startsWith(root + path.sep)) return { skip: "The file is outside the folder." };
      return { text: decoder.decode(await handle.readFile()), size: info.size };
    } finally {
      await handle.close();
    }
  } catch {
    return { skip: "The file could not be read as UTF-8 text." };
  }
}

async function ensureInside(root: string, rel: string): Promise<string> {
  const full = path.join(root, rel);
  await mkdir(path.dirname(full), { recursive: true });
  const parent = await realpath(path.dirname(full));
  if (parent !== root && !parent.startsWith(root + path.sep)) throw new AppError("FORBIDDEN", "That path is outside the sync folder.");
  return full;
}

/** A new file, never over an existing one. */
async function createFile(root: string, rel: string, text: string): Promise<void> {
  const full = await ensureInside(root, rel);
  const handle = await open(full, "wx");
  try {
    await handle.writeFile(text, "utf8");
  } finally {
    await handle.close();
  }
}

/** Replaces a regular file whole: written beside it, then moved over it, so a reader never sees half a file. */
async function replaceFile(root: string, rel: string, text: string): Promise<void> {
  const full = await ensureInside(root, rel);
  if (!(await lstat(full)).isFile()) throw new AppError("FORBIDDEN", "Not a regular file.");
  const tmp = path.join(path.dirname(full), `.anamnesis-${randomBytes(6).toString("hex")}.tmp`);
  try {
    await writeFile(tmp, text, { encoding: "utf8", flag: "wx" });
    await rename(tmp, full);
  } catch (error) {
    await unlink(tmp).catch(() => undefined);
    throw error;
  }
}

const fieldsOf = (note: SyncNote): Fields => ({ title: note.title, content: note.content, tags: note.tags, favorite: note.isFavorite });

/** True when the file this app would write for these fields reads back to the same fields. */
function writable(fields: Fields): boolean {
  const back = readSyncFile("x.md", syncFileText(fields), { tags: [], favorite: false });
  return "fields" in back && stateOf(back.fields) === stateOf(fields);
}

export type SyncOptions = { apply: boolean; /** The background run: only notes already paired with a file; nothing is created on either side. */ linkedOnly?: boolean };

export async function runVaultSync(userId: string, options: SyncOptions): Promise<SyncReport> {
  const { apply, linkedOnly = false } = options;
  const root = await openRoot();
  const links = await repo.listLinks(userId);
  if (links.length === 0 && (await repo.usedByAnotherAccount(userId))) throw new AppError("FORBIDDEN", "This folder is already used by another account.");

  const report: SyncReport = { apply, counts: emptyCounts(), items: [], linked: links.length };
  const note = (action: SyncAction, p: string, title: string, reason?: string) => {
    report.counts[action]++;
    if (report.items.length < SYNC_REPORT_ITEMS) report.items.push({ action, path: p, title: title.replace(/\p{Cc}/gu, " ").slice(0, 200), ...(reason ? { reason } : {}) });
  };
  let changes = 0;
  const room = () => changes < SYNC.maxChangesPerRun;
  let budget = MAX_BYTES_READ_PER_RUN;

  const { files } = await scan(root);
  const linkedPaths = new Set(links.map((link) => link.path));
  const taken = new Set([...files.keys()].map((p) => p.normalize("NFC").toLowerCase()));

  const notes = new Map((await repo.notesByIds(userId, links.map((link) => link.noteId))).map((n) => [n.id, n]));
  const cache = new Map<string, Read>();
  const read = async (rel: string): Promise<Read> => {
    const hit = cache.get(rel);
    if (hit) return hit;
    const got = await readSafe(root, rel);
    if ("text" in got) {
      if (budget - got.size < 0) {
        const deferred: Read = { skip: "deferred" };
        cache.set(rel, deferred);
        return deferred;
      }
      budget -= got.size;
    }
    cache.set(rel, got);
    return got;
  };

  // Unlinked files, read once: needed to follow a moved file and to import new ones.
  const unlinked: { rel: string; fields: Fields; ours: boolean; extras: boolean }[] = [];
  const claimed = new Set<string>();
  if (!linkedOnly) {
    for (const rel of [...files.keys()].sort()) {
      if (linkedPaths.has(rel)) continue;
      const got = await read(rel);
      if ("skip" in got) {
        if (got.skip === "deferred") report.counts.deferred++;
        else note("skipped-file", rel, rel, got.skip);
        continue;
      }
      const parsed = readSyncFile(rel, got.text, { tags: [], favorite: false });
      if ("skip" in parsed) note("skipped-file", rel, rel, parsed.skip);
      else unlinked.push({ rel, ...parsed });
    }
  }

  // --- notes already paired with a file ---
  for (const link of links) {
    const n = notes.get(link.noteId);
    if (!n) continue;
    let rel = link.path;
    let got: Read | null = files.has(rel) ? await read(rel) : null;

    if (got === null && !linkedOnly && !n.locked && n.deletedAt === null) {
      const matches = unlinked.filter((u) => !claimed.has(u.rel) && u.fields.title.normalize("NFC") === n.title.normalize("NFC"));
      if (matches.length === 1) {
        const moved = matches[0];
        claimed.add(moved.rel);
        note("moved", moved.rel, n.title, `was ${link.path}`);
        if (apply) await repo.setLink(userId, n.id, moved.rel, link.state);
        rel = moved.rel;
        got = await read(rel);
      }
    }

    let file: { state: string; extras: boolean; fields: Fields } | null = null;
    if (got !== null) {
      if ("skip" in got) {
        if (got.skip === "deferred") report.counts.deferred++;
        else note("skipped-file", rel, n.title, got.skip);
        continue;
      }
      const parsed = readSyncFile(rel, got.text, { tags: n.tags, favorite: n.isFavorite });
      if ("skip" in parsed) {
        note("skipped-file", rel, n.title, parsed.skip);
        continue;
      }
      file = { state: stateOf(parsed.fields), extras: parsed.extras, fields: parsed.fields };
    }

    const noteState = stateOf(fieldsOf(n));
    const decision = decideLinked({ link: { state: link.state }, note: { state: noteState, trashed: n.deletedAt !== null, locked: n.locked }, file });
    if (linkedOnly && decision === "restore-file") {
      report.counts.unchanged++;
      continue;
    }
    switch (decision) {
      case "none":
        report.counts.unchanged++;
        break;
      case "skip-locked":
        note("skipped-locked", rel, n.title);
        break;
      case "skip-trashed":
        note("skipped-trashed", rel, n.title);
        break;
      case "conflict":
        note("conflict", rel, n.title);
        break;
      case "blocked":
        note("blocked", rel, n.title);
        break;
      case "adopt-state":
        report.counts.unchanged++;
        if (apply) await repo.setState(userId, n.id, noteState);
        break;
      case "pull": {
        if (!room()) {
          report.counts.deferred++;
          break;
        }
        changes++;
        note("note-updated", rel, file!.fields.title);
        if (apply) {
          await noteService.updateNote(userId, n.id, { title: file!.fields.title, content: file!.fields.content, tags: file!.fields.tags, isFavorite: file!.fields.favorite, projectId: n.projectId, courseId: n.courseId });
          await repo.setState(userId, n.id, file!.state);
        }
        break;
      }
      case "push":
      case "restore-file": {
        if (!writable(fieldsOf(n))) {
          note("unwritable", rel, n.title, "Its text cannot be written as a file and read back the same.");
          break;
        }
        if (!room()) {
          report.counts.deferred++;
          break;
        }
        changes++;
        note(decision === "push" ? "file-updated" : "file-restored", rel, n.title);
        if (apply) {
          if (decision === "push") {
            // The file may have changed since it was read: look again just before writing over it.
            const again = await readSafe(root, rel);
            const parsed = "text" in again ? readSyncFile(rel, again.text, { tags: n.tags, favorite: n.isFavorite }) : null;
            if (!parsed || "skip" in parsed || stateOf(parsed.fields) !== file!.state) {
              report.counts["file-updated"]--;
              note("conflict", rel, n.title, "The file changed while syncing.");
              break;
            }
            await replaceFile(root, rel, syncFileText(fieldsOf(n)));
          } else {
            await createFile(root, rel, syncFileText(fieldsOf(n))).catch(async (error: NodeJS.ErrnoException) => {
              if (error.code !== "EEXIST") throw error;
            });
          }
          await repo.setState(userId, n.id, noteState);
        }
        break;
      }
    }
  }

  if (linkedOnly) return report;

  // --- files with no note ---
  const liveNotes = await repo.unlinkedLiveNotes(userId);
  const byTitle = new Map<string, SyncNote[]>();
  for (const n of liveNotes) {
    const key = normalizeTitle(n.title);
    byTitle.set(key, [...(byTitle.get(key) ?? []), n]);
  }
  const titlesInUse = new Set((await repo.liveTitles(userId)).map(normalizeTitle));
  const pairedNow = new Set<string>();

  for (const file of unlinked) {
    if (claimed.has(file.rel)) continue;
    const key = normalizeTitle(file.fields.title);
    const candidates = (byTitle.get(key) ?? []).filter((n) => !pairedNow.has(n.id));
    const same = candidates.find((n) => stateOf(fieldsOf(n)) === stateOf(file.fields));
    if (same) {
      pairedNow.add(same.id);
      note("linked", file.rel, same.title);
      if (apply) await repo.setLink(userId, same.id, file.rel, stateOf(file.fields));
      continue;
    }
    if (titlesInUse.has(key)) {
      note("clash", file.rel, file.fields.title);
      continue;
    }
    if (!room()) {
      report.counts.deferred++;
      continue;
    }
    changes++;
    titlesInUse.add(key);
    note("note-created", file.rel, file.fields.title);
    if (apply) {
      const created = await noteService.createNote(userId, { title: file.fields.title, content: file.fields.content, tags: file.fields.tags, isFavorite: file.fields.favorite, projectId: null, courseId: null });
      await repo.setLink(userId, created.id, file.rel, stateOf(file.fields));
    }
  }

  // --- notes with no file ---
  for (const n of liveNotes) {
    if (pairedNow.has(n.id)) continue;
    if (unlinked.some((f) => stateOf(f.fields) === stateOf(fieldsOf(n)) && normalizeTitle(f.fields.title) === normalizeTitle(n.title))) continue;
    if (!writable(fieldsOf(n))) {
      note("unwritable", n.title, n.title, "Its text cannot be written as a file and read back the same.");
      continue;
    }
    if (!room()) {
      report.counts.deferred++;
      continue;
    }
    changes++;
    const rel = newFilePath(n.title, taken);
    note("file-created", rel, n.title);
    if (apply) {
      await createFile(root, rel, syncFileText(fieldsOf(n)));
      await repo.setLink(userId, n.id, rel, stateOf(fieldsOf(n)));
    }
  }

  return report;
}

/** Stops syncing. Pairings are forgotten; no note and no file is touched. */
export async function stopVaultSync(userId: string): Promise<number> {
  return repo.deleteLinks(userId);
}

export async function vaultSyncStatus(userId: string): Promise<{ folder: boolean; linked: number }> {
  return { folder: syncFolder() !== null, linked: await repo.countLinks(userId) };
}

/** The background run: every account that has pairings, only those pairs. */
export async function runVaultSyncTick(): Promise<void> {
  if (!syncFolder()) return;
  for (const userId of await repo.accountsWithLinks()) {
    try {
      await runVaultSync(userId, { apply: true, linkedOnly: true });
    } catch (error) {
      console.error("[vault-sync] failed:", error instanceof Error ? error.message : "unknown error");
    }
  }
}

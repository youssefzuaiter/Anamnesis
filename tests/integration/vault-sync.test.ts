/**
 * Folder sync (ROADMAP item 66) against a real Postgres and a real folder. What must NOT happen: anything written by a preview; a file or
 * note overwritten when both sides changed; a locked or trashed note read or written; anything deleted on either side; a link, a
 * hidden folder or a file outside the folder followed; another account's notes in the folder or its links touched.
 */
import "dotenv/config";
import { test, after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rename, rm, symlink, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/api-response";
import { createNote, deleteNote } from "@/services/note-service";
import { runVaultSync, runVaultSyncTick, stopVaultSync } from "@/services/vault-sync-service";

const made: string[] = [];
const newUser = async () => {
  const user = await prisma.user.create({ data: { email: `sync-${randomUUID()}@test.local`, passwordHash: "x" } });
  made.push(user.id);
  return user.id;
};
let dir = "";
let outside = "";
before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "sync-"));
  outside = await mkdtemp(path.join(tmpdir(), "outside-"));
  process.env.OBSIDIAN_SYNC_DIR = dir;
});
after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
  await rm(dir, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

const input = (title: string, content = "text", tags: string[] = []) => ({ title, content, tags, isFavorite: false, projectId: null, courseId: null });
const refuses = async (promise: Promise<unknown>, code: string) => assert.rejects(promise, (e) => e instanceof AppError && e.code === code, `expected ${code}`);
async function fresh() {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir);
  await prisma.noteSync.deleteMany({ where: { userId: { in: made } } });
  return newUser();
}
const list = async () => (await readdir(dir)).sort();
const links = (u: string) => prisma.noteSync.count({ where: { userId: u } });

test("a preview writes nothing; the run writes files for notes and notes for files; a second run changes nothing", async () => {
  const u = await fresh();
  const n = await createNote(u, input("Backprop", "chain rule", ["ml"]));
  await writeFile(path.join(dir, "From Obsidian.md"), "# Hello\n\nbody\n");

  const preview = await runVaultSync(u, { apply: false });
  assert.equal(preview.counts["file-created"], 1);
  assert.equal(preview.counts["note-created"], 1);
  assert.deepEqual(await list(), ["From Obsidian.md"]);
  assert.equal(await links(u), 0);
  assert.equal(await prisma.note.count({ where: { userId: u } }), 1);

  const run = await runVaultSync(u, { apply: true });
  assert.equal(run.counts["file-created"], 1);
  assert.equal(run.counts["note-created"], 1);
  assert.deepEqual(await list(), ["Backprop.md", "From Obsidian.md"]);
  const text = await readFile(path.join(dir, "Backprop.md"), "utf8");
  assert.ok(text.includes("chain rule") && text.includes('"ml"'));
  const made2 = await prisma.note.findFirst({ where: { userId: u, title: "From Obsidian" } });
  assert.equal(made2?.content, "# Hello\n\nbody\n");
  assert.equal(await links(u), 2);

  const again = await runVaultSync(u, { apply: true });
  assert.equal(again.counts.unchanged, 2);
  for (const key of ["file-created", "note-created", "note-updated", "file-updated", "conflict"] as const) assert.equal(again.counts[key], 0, key);
  assert.ok(n.id);
});

test("an edited file updates its note (the old text kept as a version); an edited note updates its file", async () => {
  const u = await fresh();
  const n = await createNote(u, input("Plan", "one"));
  await runVaultSync(u, { apply: true });
  await writeFile(path.join(dir, "Plan.md"), "two\n");
  const pull = await runVaultSync(u, { apply: true });
  assert.equal(pull.counts["note-updated"], 1);
  assert.equal((await prisma.note.findUniqueOrThrow({ where: { id: n.id } })).content, "two\n");
  assert.equal(await prisma.noteVersion.count({ where: { noteId: n.id } }), 1);

  await prisma.note.update({ where: { id: n.id }, data: { content: "three" } });
  const push = await runVaultSync(u, { apply: true });
  assert.equal(push.counts["file-updated"], 1);
  assert.ok((await readFile(path.join(dir, "Plan.md"), "utf8")).endsWith("three"));
  assert.equal((await runVaultSync(u, { apply: true })).counts.unchanged, 1);
});

test("changed on both sides: nothing is written on either side", async () => {
  const u = await fresh();
  const n = await createNote(u, input("Both", "start"));
  await runVaultSync(u, { apply: true });
  await writeFile(path.join(dir, "Both.md"), "from the file\n");
  await prisma.note.update({ where: { id: n.id }, data: { content: "from the app" } });
  const report = await runVaultSync(u, { apply: true });
  assert.equal(report.counts.conflict, 1);
  assert.equal(await readFile(path.join(dir, "Both.md"), "utf8"), "from the file\n");
  assert.equal((await prisma.note.findUniqueOrThrow({ where: { id: n.id } })).content, "from the app");
});

test("a locked note is never written to the folder and a linked one is never read or changed after it is locked", async () => {
  const u = await fresh();
  const secret = await createNote(u, input("Diary", "plain"));
  await prisma.note.update({ where: { id: secret.id }, data: { locked: true, content: "nxl1:ciphertext" } });
  await runVaultSync(u, { apply: true });
  assert.deepEqual(await list(), []);

  const n = await createNote(u, input("Later", "a"));
  await runVaultSync(u, { apply: true });
  await prisma.note.update({ where: { id: n.id }, data: { locked: true, content: "nxl1:cipher2" } });
  await writeFile(path.join(dir, "Later.md"), "overwrite attempt\n");
  const report = await runVaultSync(u, { apply: true });
  assert.equal(report.counts["skipped-locked"], 1);
  assert.equal((await prisma.note.findUniqueOrThrow({ where: { id: n.id } })).content, "nxl1:cipher2");
  assert.equal(await readFile(path.join(dir, "Later.md"), "utf8"), "overwrite attempt\n");
});

test("a trashed note is left alone, and nothing is deleted on either side", async () => {
  const u = await fresh();
  const n = await createNote(u, input("Gone", "x"));
  await runVaultSync(u, { apply: true });
  await deleteNote(u, n.id);
  await writeFile(path.join(dir, "Gone.md"), "edited\n");
  const report = await runVaultSync(u, { apply: true });
  assert.equal(report.counts["skipped-trashed"], 1);
  assert.equal((await prisma.note.findUniqueOrThrow({ where: { id: n.id } })).content, "x");
  assert.deepEqual(await list(), ["Gone.md"]);
});

test("a file with properties the app cannot hold is never rewritten", async () => {
  const u = await fresh();
  const n = await createNote(u, input("Rich", "a"));
  await runVaultSync(u, { apply: true });
  const rich = "---\nstatus: draft\naliases: [x]\n---\na\n";
  await writeFile(path.join(dir, "Rich.md"), rich);
  await runVaultSync(u, { apply: true }); // the file changed (properties only): a pull, content equal
  await prisma.note.update({ where: { id: n.id }, data: { content: "b" } });
  const report = await runVaultSync(u, { apply: true });
  assert.equal(report.counts.blocked, 1);
  assert.equal(await readFile(path.join(dir, "Rich.md"), "utf8"), rich);
});

test("links, hidden folders, other file types, non-UTF-8 and huge files are not followed or read; a file outside the folder is never touched", async () => {
  const u = await fresh();
  await writeFile(path.join(outside, "Secret.md"), "outside text\n");
  await symlink(path.join(outside, "Secret.md"), path.join(dir, "Link.md"));
  await symlink(outside, path.join(dir, "Folder"));
  await mkdir(path.join(dir, ".obsidian"));
  await writeFile(path.join(dir, ".obsidian", "Config.md"), "hidden\n");
  await writeFile(path.join(dir, ".Dot.md"), "hidden\n");
  await writeFile(path.join(dir, "Notes.txt"), "not markdown\n");
  await writeFile(path.join(dir, "Bad.md"), Buffer.from([0xff, 0xfe, 0x41, 0xc3, 0x28]));
  await writeFile(path.join(dir, "Huge.md"), "x".repeat(600_000));
  await writeFile(path.join(dir, "Nul.md"), "a\u0000b");
  await writeFile(path.join(dir, "Fine.md"), "fine\n");
  const report = await runVaultSync(u, { apply: true });
  assert.equal(report.counts["note-created"], 1);
  const titles = (await prisma.note.findMany({ where: { userId: u } })).map((x) => x.title);
  assert.deepEqual(titles, ["Fine"]);
  assert.equal(await readFile(path.join(outside, "Secret.md"), "utf8"), "outside text\n");
  assert.deepEqual(await readdir(outside), ["Secret.md"]);
});

test("a title that another note already has is not imported over it; the note's own file is never replaced by a new name collision", async () => {
  const u = await fresh();
  await createNote(u, input("Same", "mine"));
  await runVaultSync(u, { apply: true });
  await writeFile(path.join(dir, "Other.md"), "---\nanamnesis: 1\ntitle: \"Same\"\n---\n\ndifferent\n");
  const report = await runVaultSync(u, { apply: true });
  assert.equal(report.counts.clash, 1);
  assert.equal(await prisma.note.count({ where: { userId: u } }), 1);
  assert.ok((await readFile(path.join(dir, "Same.md"), "utf8")).includes("mine"));
});

test("a missing file is written again by a run, not by the background tick; a moved file is followed", async () => {
  const u = await fresh();
  const a = await createNote(u, input("Alpha", "a"));
  const b = await createNote(u, input("Beta", "b"));
  await runVaultSync(u, { apply: true });
  await rm(path.join(dir, "Alpha.md"));
  await mkdir(path.join(dir, "Sub"));
  await rename(path.join(dir, "Beta.md"), path.join(dir, "Sub", "Beta.md"));
  await runVaultSyncTick();
  assert.equal(await stat(path.join(dir, "Alpha.md")).then(() => true, () => false), false);
  const report = await runVaultSync(u, { apply: true });
  assert.equal(report.counts["file-restored"], 1);
  assert.equal(report.counts.moved, 1);
  assert.equal((await prisma.noteSync.findUniqueOrThrow({ where: { noteId: b.id } })).path, "Sub/Beta.md");
  assert.equal(await prisma.note.count({ where: { userId: u } }), 2);
  assert.ok(a.id);
});

test("the background tick follows linked notes only: it creates neither notes nor files", async () => {
  const u = await fresh();
  const n = await createNote(u, input("Tick", "one"));
  await runVaultSync(u, { apply: true });
  await writeFile(path.join(dir, "Tick.md"), "two\n");
  await writeFile(path.join(dir, "New.md"), "new\n");
  await createNote(u, input("Unlinked", "x"));
  await runVaultSyncTick();
  assert.equal((await prisma.note.findUniqueOrThrow({ where: { id: n.id } })).content, "two\n");
  assert.equal(await prisma.note.count({ where: { userId: u } }), 2);
  assert.deepEqual(await list(), ["New.md", "Tick.md"]);
});

test("another account cannot use the folder, never sees it, and stopping removes only the caller's links", async () => {
  const u = await fresh();
  const v = await newUser();
  await createNote(u, input("Mine", "m"));
  const theirs = await createNote(v, input("Theirs", "t"));
  await runVaultSync(u, { apply: true });
  await refuses(runVaultSync(v, { apply: true }), "FORBIDDEN");
  assert.ok(!(await list()).includes("Theirs.md"));
  assert.equal(await prisma.noteSync.count({ where: { noteId: theirs.id } }), 0);
  assert.equal(await stopVaultSync(v), 0);
  assert.equal(await stopVaultSync(u), 1);
  assert.deepEqual(await list(), ["Mine.md"]);
  assert.equal(await prisma.note.count({ where: { userId: u } }), 1);
});

test("with no folder configured, or one that does not exist, a run is refused in a sentence", async () => {
  const u = await fresh();
  const saved = process.env.OBSIDIAN_SYNC_DIR;
  try {
    delete process.env.OBSIDIAN_SYNC_DIR;
    await refuses(runVaultSync(u, { apply: false }), "VALIDATION_ERROR");
    process.env.OBSIDIAN_SYNC_DIR = path.join(dir, "nope");
    await refuses(runVaultSync(u, { apply: false }), "VALIDATION_ERROR");
    process.env.OBSIDIAN_SYNC_DIR = "relative/dir";
    await refuses(runVaultSync(u, { apply: false }), "VALIDATION_ERROR");
  } finally {
    process.env.OBSIDIAN_SYNC_DIR = saved;
  }
});

test("hostile titles become safe file names inside the folder", async () => {
  const u = await fresh();
  for (const title of ["../../escape", "a/b\\c", "CON", ".hidden", "x".repeat(200)]) await createNote(u, input(title, "t"));
  await runVaultSync(u, { apply: true });
  const names = await list();
  assert.equal(names.length, 5);
  for (const name of names) assert.ok(!name.startsWith(".") && !name.includes("/") && Buffer.byteLength(name) <= 200, name);
  assert.deepEqual(await readdir(path.dirname(dir)).then((x) => x.filter((f) => f === "escape.md")), []);
});

test("both sides changed to the same text: only the record is brought up to date, and a preview does not even do that", async () => {
  const u = await fresh();
  const n = await createNote(u, input("Twin", "start"));
  await runVaultSync(u, { apply: true });
  const before = await prisma.noteSync.findUniqueOrThrow({ where: { noteId: n.id } });
  await prisma.note.update({ where: { id: n.id }, data: { content: "same\n" } });
  await writeFile(path.join(dir, "Twin.md"), "same\n");
  await runVaultSync(u, { apply: false });
  assert.equal((await prisma.noteSync.findUniqueOrThrow({ where: { noteId: n.id } })).state, before.state);
  await runVaultSync(u, { apply: true });
  assert.notEqual((await prisma.noteSync.findUniqueOrThrow({ where: { noteId: n.id } })).state, before.state);
  assert.equal((await runVaultSync(u, { apply: true })).counts.unchanged, 1);
});

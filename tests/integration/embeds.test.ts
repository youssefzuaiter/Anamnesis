/**
 * Embeds and place links (ROADMAP item 64) against a real Postgres. What matters is what must NOT happen: another
 * account's note shown, a note in the trash or a locked one shown, a link that does not resolve counted as one, an
 * embed that grows a page without limit, and text from another note slipping in where nothing was embedded.
 */
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import * as lock from "@/services/note-lock-service";
import { createNote, deleteNote, updateNote } from "@/services/note-service";
import { resolveEmbeds, resolveLinkTargets } from "@/services/embed-service";
import { getBacklinks, getOutgoingLinks } from "@/repositories/link-repository";
import { findNotesForEmbed } from "@/repositories/note-repository";
import { EMBED_MAX_CHARS, MAX_EMBEDS } from "@/lib/note-places";

const made: string[] = [];
const newUser = async () => {
  const user = await prisma.user.create({ data: { email: `embeds-${randomUUID()}@test.local`, passwordHash: "x" } });
  made.push(user.id);
  return user.id;
};
after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});

const input = (title: string, content: string) => ({ title, content, tags: [], isFavorite: false, projectId: null, courseId: null });
const SOURCE = ["# Course", "", "Opening paragraph. ^intro", "", "## Plan", "Week one: read.", "", "## Exams", "Final in December."].join("\n");

test("a whole note, a heading and a block resolve to the caller's note, with the place", async () => {
  const me = await newUser();
  const source = await createNote(me, input("Course notes", SOURCE));
  const targets = await resolveLinkTargets(me, ["course notes", "Course notes#Plan", "Course notes#^intro", "Nothing here", "Nothing here#Plan"]);
  assert.deepEqual(targets.get("course notes"), { id: source.id, title: "Course notes", place: null });
  assert.deepEqual(targets.get("course notes#plan")?.place, { kind: "heading", text: "Plan" });
  assert.deepEqual(targets.get("course notes#^intro")?.place, { kind: "block", id: "intro" });
  assert.equal(targets.get("nothing here"), null);
  assert.equal(targets.get("nothing here#plan"), null);
});

test("a title that itself holds a # wins over reading the # as a place", async () => {
  const me = await newUser();
  const sharp = await createNote(me, input("C# basics", "about C#"));
  await createNote(me, input("C", "just C"));
  const targets = await resolveLinkTargets(me, ["C# basics"]);
  assert.equal(targets.get("c# basics")?.id, sharp.id);
  assert.equal(targets.get("c# basics")?.place, null);
});

test("embeds show the named place, the heading's section or the block, and nothing more", async () => {
  const me = await newUser();
  await createNote(me, input("Course notes", SOURCE));
  const host = "![[Course notes#Plan]]\n\n![[Course notes#^intro]]\n\n![[Course notes#Missing]]\n\n![[Ghost]]";
  const views = await resolveEmbeds(me, host);
  const plan = views["course notes#plan"];
  assert.equal(plan.status, "ok");
  if (plan.status === "ok") {
    assert.equal(plan.markdown, "## Plan\nWeek one: read.");
    assert.ok(!plan.markdown.includes("Exams"));
  }
  const block = views["course notes#^intro"];
  assert.equal(block.status === "ok" && block.markdown, "Opening paragraph.");
  assert.equal(views["course notes#missing"].status, "no-place");
  assert.equal(views["ghost"].status, "missing");
});

test("another account's note, a trashed note and a note with the same title in another account are never shown", async () => {
  const me = await newUser();
  const other = await newUser();
  await createNote(other, input("Secret plan", "the other account's private text"));
  const trashed = await createNote(me, input("Old note", "text that is in the trash"));
  await deleteNote(me, trashed.id);
  await createNote(other, input("Shared title", "other's text"));
  const mine = await createNote(me, input("Shared title", "my text"));

  const views = await resolveEmbeds(me, "![[Secret plan]]\n\n![[Old note]]\n\n![[Shared title]]");
  assert.equal(views["secret plan"].status, "missing");
  assert.equal(views["old note"].status, "missing");
  const shared = views["shared title"];
  assert.equal(shared.status === "ok" && shared.noteId, mine.id);
  assert.equal(shared.status === "ok" && shared.markdown, "my text");
  assert.ok(!JSON.stringify(views).includes("private text"));
});

test("a locked note is never embedded, and nothing of its stored text is returned", async () => {
  const me = await newUser();
  const note = await createNote(me, input("Diary", "Dear diary, today I wrote this. ^entry"));
  await lock.lockWithNotePassword(me, note.id, "a long password 123");
  const views = await resolveEmbeds(me, "![[Diary]]\n\n![[Diary#^entry]]");
  assert.equal(views["diary"].status, "locked");
  assert.equal(views["diary#^entry"].status, "locked");
  assert.ok(!JSON.stringify(views).includes("nxl1:"), "not even the envelope");
  assert.ok(!JSON.stringify(views).includes("Dear diary"));
});

test("an embed is cut at the limit, and at most MAX_EMBEDS lines are read", async () => {
  const me = await newUser();
  const big = await createNote(me, input("Big", Array.from({ length: 3000 }, (_, i) => `line ${i}`).join("\n")));
  const views = await resolveEmbeds(me, "![[Big]]");
  const view = views["big"];
  assert.ok(view.status === "ok" && view.truncated && view.markdown.length <= EMBED_MAX_CHARS);

  const lines = Array.from({ length: MAX_EMBEDS + 6 }, (_, i) => `![[Big#^b${i}x]]`).join("\n\n");
  assert.equal(Object.keys(await resolveEmbeds(me, lines)).length, MAX_EMBEDS);
  void big;
});

test("only one level: the text shown is not searched for further embeds, and its own links are resolved", async () => {
  const me = await newUser();
  const deep = await createNote(me, input("Deep", "deep text"));
  await createNote(me, input("Middle", "Middle text.\n\n![[Deep]]\n\nSee [[Deep]]."));
  const views = await resolveEmbeds(me, "![[Middle]]");
  const view = views["middle"];
  assert.ok(view.status === "ok");
  if (view.status === "ok") {
    assert.ok(!("deep" in views), "no embed of the embedded text was resolved");
    assert.equal(view.links["deep"]?.id, deep.id);
  }
});

test("a note's own embed and place links are saved as links, and show as backlinks of the note they name", async () => {
  const me = await newUser();
  const source = await createNote(me, input("Course notes", SOURCE));
  const other = await createNote(me, input("Elsewhere", "nothing"));
  const host = await createNote(me, input("Weekly", "![[Course notes#Plan]]\n\nsee [[Elsewhere#^x1]] and [[Ghost#Plan]]"));
  assert.deepEqual((await getOutgoingLinks(me, host.id)).map((n) => n.id).sort(), [other.id, source.id].sort());
  assert.deepEqual((await getBacklinks(me, source.id)).map((n) => n.id), [host.id]);

  // Editing the line away removes the link; the text is the only source.
  await updateNote(me, host.id, input("Weekly", "no links now"));
  assert.deepEqual(await getOutgoingLinks(me, host.id), []);
});

test("a hostile page (100,000 characters of brackets, hashes and carets) resolves in bounded time", async () => {
  const me = await newUser();
  const started = Date.now();
  const text = ["![[".repeat(30_000), "![[a#^b]]\n".repeat(10_000), " ^a".repeat(30_000)].join("\n");
  await resolveEmbeds(me, text);
  assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`);
});

test("the repository read on its own: only the caller's live notes, whatever ids it is handed", async () => {
  const me = await newUser();
  const other = await newUser();
  const mine = await createNote(me, input("Mine", "my text"));
  const theirs = await createNote(other, input("Theirs", "their text"));
  const gone = await createNote(me, input("Gone", "trashed text"));
  await deleteNote(me, gone.id);
  const rows = await findNotesForEmbed(me, [mine.id, theirs.id, gone.id, randomUUID()]);
  assert.deepEqual(rows.map((row) => row.id), [mine.id]);
  assert.deepEqual(await findNotesForEmbed(me, []), []);
});

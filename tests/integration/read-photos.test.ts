/** The words in a photo (ROADMAP item 87), against a real Postgres and the real disk. The reader and the embedder are stood in for. */
import "dotenv/config";
import { test, after, mock } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { prisma } from "@/lib/prisma";
import * as ollama from "@/lib/ollama";
import { AppError } from "@/lib/api-response";
import { EMBEDDING_DIMENSIONS } from "@/lib/config";
import { deleteAttachment } from "@/lib/attachment-store";
import { deleteAttachmentRow, listForNote } from "@/repositories/attachment-repository";
import { attachFile, readPhoto, savePhotoText } from "@/services/attachment-service";
import { retrieveContext } from "@/services/assistant-service";
import { mergeNotes } from "@/services/duplicate-service";
import * as noteService from "@/services/note-service";
import { reindexEverything } from "@/services/reindex-service";
import { searchEverything } from "@/services/search-service";
import { readerAt, type Reader } from "@/lib/text-reader";

let embedding = true;
const vectorFor = (text: string) => {
  const v = new Array(EMBEDDING_DIMENSIONS).fill(0);
  v[/whiteboard/i.test(text) ? 0 : 1] = 1;
  return v;
};
mock.method(ollama.ollama, "embed", async (request: { input: string | string[] }) => {
  if (!embedding) throw new Error("off");
  return { embeddings: [request.input].flat().map(vectorFor) };
});

const made: string[] = [];
const newUser = async () => {
  const user = await prisma.user.create({ data: { email: `photos-${randomUUID()}@test.local`, passwordHash: "x" } });
  made.push(user.id);
  return user.id;
};
after(async () => {
  for (const row of await prisma.attachment.findMany({ where: { userId: { in: made } } })) await deleteAttachment(row.storageKey);
  await prisma.user.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const WORDS = "Whiteboard: error E1047 means the sensor is offline";
const says = (text: string): Reader => async () => ({ pages: [text], total: 1 });
const never: Reader = async () => assert.fail("nothing should be read");
const note = (userId: string, title = "Lab notes") =>
  noteService.createNote(userId, { title, content: "Plain text of the note.", tags: [], isFavorite: false, projectId: null, courseId: null });
const photo = async (userId: string, noteId: string, name = "board.png") =>
  (await attachFile(userId, noteId, new File([PNG as BlobPart], name, { type: "image/png" }))).id;
const row = (id: string) => prisma.attachment.findUniqueOrThrow({ where: { id } });
const chunks = (userId: string) => prisma.workspaceEmbedding.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { sourceType: true, sourceId: true, attachmentId: true, contentChunk: true } });
const ofPhotos = async (userId: string) => (await chunks(userId)).filter((c) => c.attachmentId !== null);

test("the words are kept with the photo, searchable under its note, and an answer names the photo", async () => {
  const me = await newUser();
  const host = await note(me);
  const id = await photo(me, host.id);
  let given: Uint8Array | null = null;
  await readPhoto(me, id, async (bytes) => ((given = new Uint8Array(bytes)), { pages: [WORDS], total: 1 }));
  assert.deepEqual(given, PNG);
  assert.equal((await row(id)).readText, WORDS);
  assert.deepEqual(await ofPhotos(me), [{ sourceType: "note", sourceId: host.id, attachmentId: id, contentChunk: WORDS }]);

  const { citations } = await retrieveContext(me, "What does E1047 on the whiteboard mean?");
  assert.deepEqual([citations[0].title, citations[0].photo, citations[0].excerpt], ["Lab notes", "board.png", WORDS]);
  const { hits } = await searchEverything(me, "whiteboard");
  assert.deepEqual([hits[0].id, hits[0].detail], [host.id, "In the photo board.png"]);
  const own = (await retrieveContext(me, "Plain text of the note?")).citations.find((c) => c.excerpt.includes("Plain"));
  assert.equal(own?.photo, null);
});

test("saving the note keeps its photos findable, even while the embedder is off", async () => {
  const me = await newUser();
  const host = await note(me);
  await readPhoto(me, await photo(me, host.id), says(WORDS));
  const input = { title: host.title, content: "Other text.", tags: [], isFavorite: false, projectId: null, courseId: null };
  await noteService.updateNote(me, host.id, input);
  assert.equal((await ofPhotos(me)).length, 1);
  assert.equal((await chunks(me)).length, 2);
  embedding = false;
  await noteService.updateNote(me, host.id, { ...input, content: "Third text." });
  embedding = true;
  assert.equal((await ofPhotos(me)).length, 1);
  assert.equal((await chunks(me)).length, 1);
});

test("another account can neither read, correct nor find it", async () => {
  const [me, other] = [await newUser(), await newUser()];
  const id = await photo(me, (await note(me)).id);
  await assert.rejects(readPhoto(other, id, never), { code: "RESOURCE_NOT_FOUND" });
  await assert.rejects(savePhotoText(other, id, "mine now"), { code: "RESOURCE_NOT_FOUND" });
  assert.equal((await row(id)).readText, null);
  await readPhoto(me, id, says(WORDS));
  assert.deepEqual((await retrieveContext(other, "whiteboard E1047")).citations, []);
});

test("a photo in the trash or on a locked note, and a file that is not a photo, are not read", async () => {
  const me = await newUser();
  const host = await note(me);
  const text = await attachFile(me, host.id, new File(["hello"], "a.txt", { type: "text/plain" }));
  await assert.rejects(readPhoto(me, text.id, never), { code: "VALIDATION_ERROR" });
  await assert.rejects(savePhotoText(me, text.id, "x"), { code: "VALIDATION_ERROR" });
  const id = await photo(me, host.id);
  await prisma.note.update({ where: { id: host.id }, data: { locked: true } });
  await assert.rejects(readPhoto(me, id, never), { code: "RESOURCE_NOT_FOUND" });
  await prisma.note.update({ where: { id: host.id }, data: { locked: false } });
  await noteService.deleteNote(me, host.id);
  await assert.rejects(readPhoto(me, id, never), { code: "RESOURCE_NOT_FOUND" });
  await assert.rejects(savePhotoText(me, id, "x"), { code: "RESOURCE_NOT_FOUND" });
});

test("a reading that fails is remembered as one, and a later one still works", async () => {
  const me = await newUser();
  const id = await photo(me, (await note(me)).id);
  await assert.rejects(readPhoto(me, id, async () => { throw new AppError("INTEGRATION_ERROR", "off"); }), { code: "INTEGRATION_ERROR" });
  const failed = await row(id);
  assert.equal(failed.readText, null);
  assert.ok(failed.readAt);
  await readPhoto(me, id, says(" \n "));
  assert.equal((await row(id)).readText, "");
  assert.deepEqual(await ofPhotos(me), []);
});

test("a correction replaces the words everywhere, and no later reading takes it away", async () => {
  const me = await newUser();
  const id = await photo(me, (await note(me)).id);
  await readPhoto(me, id, says("Whiteboard: errar E1O47"));
  await savePhotoText(me, id, "Whiteboard: error E1047\u0000 ");
  assert.equal((await row(id)).readText, "Whiteboard: error E1047");
  assert.deepEqual((await ofPhotos(me)).map((c) => c.contentChunk), ["Whiteboard: error E1047"]);
  await readPhoto(me, id, never);
  // A correction made while the photo was being read wins too.
  const second = await photo(me, (await note(me, "Second")).id);
  await readPhoto(me, second, async () => { await savePhotoText(me, second, "Mine"); return { pages: ["Theirs"], total: 1 }; });
  assert.equal((await row(second)).readText, "Mine");
  await savePhotoText(me, id, "  ");
  assert.equal((await row(id)).readText, "");
  assert.equal((await ofPhotos(me)).some((c) => c.attachmentId === id), false);
});

test("a photo removed, before or during its reading, leaves nothing to find", async () => {
  const me = await newUser();
  const host = await note(me);
  const id = await photo(me, host.id);
  await readPhoto(me, id, says(WORDS));
  const gone = await deleteAttachmentRow(me, id);
  await deleteAttachment(gone!.storageKey);
  assert.deepEqual(await ofPhotos(me), []);
  const during = await photo(me, host.id);
  const key = (await row(during)).storageKey;
  await readPhoto(me, during, async () => { await deleteAttachmentRow(me, during); return { pages: [WORDS], total: 1 }; });
  await deleteAttachment(key);
  assert.deepEqual(await ofPhotos(me), []);
});

test("the trash, a restore, a rebuilt index and a merge keep the photos in step with their note", async () => {
  const me = await newUser();
  const host = await note(me);
  const id = await photo(me, host.id);
  await readPhoto(me, id, says(WORDS));
  await noteService.deleteNote(me, host.id);
  assert.deepEqual(await chunks(me), []);
  await noteService.restoreNote(me, host.id);
  assert.equal((await ofPhotos(me)).length, 1);

  await prisma.workspaceEmbedding.deleteMany({ where: { userId: me } });
  await reindexEverything(me);
  assert.equal((await ofPhotos(me)).length, 1);

  const keep = await note(me, "Kept");
  const drop = await prisma.note.findUniqueOrThrow({ where: { id: host.id } });
  await mergeNotes(me, { keepId: keep.id, dropId: drop.id, keepUpdatedAt: keep.updatedAt.getTime(), dropUpdatedAt: drop.updatedAt.getTime() });
  assert.equal((await listForNote(me, keep.id)).length, 1);
  assert.deepEqual((await ofPhotos(me)).map((c) => c.sourceId), [keep.id]);
});

test("the service on the Mac: what is sent, and what each answer becomes", async () => {
  let reply = { status: 200, body: JSON.stringify({ pages: ["Hi"], total: 1 }) };
  let seen: unknown;
  const server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on("data", (part) => parts.push(part)).on("end", () => {
      seen = [req.method, req.url, req.headers["x-anamnesis"], Buffer.concat(parts).length];
      if (req.url === "/elsewhere") return res.writeHead(200).end(JSON.stringify({ pages: ["Not the reader"], total: 1 }));
      res.writeHead(reply.status, { location: "/elsewhere" }).end(reply.body);
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  assert.deepEqual(await readerAt(url)(PNG), { pages: ["Hi"], total: 1 });
  assert.deepEqual(seen, ["POST", "/read", "read-text", PNG.length]);
  for (const [status, body, code] of [[422, "{}", "VALIDATION_ERROR"], [503, "{}", "INTEGRATION_ERROR"], [302, "", "INTEGRATION_ERROR"], [200, "not json", "INTEGRATION_ERROR"], [200, '{"pages":[]}', "INTEGRATION_ERROR"]] as const) {
    reply = { status, body };
    await assert.rejects(readerAt(url)(PNG), { code }, `${status} ${body}`);
  }
  server.close();
  server.closeAllConnections();
  await assert.rejects(readerAt(url)(PNG), { code: "INTEGRATION_ERROR" });
});

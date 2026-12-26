/** Storing an upload with a note (ROADMAP item 81), against a real Postgres and the real disk: whose note, which bytes, what is kept. */
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { deleteAttachment, getAttachment } from "@/lib/attachment-store";
import { attachFile } from "@/services/attachment-service";

const made: string[] = [];
const newUser = async () => {
  const user = await prisma.user.create({ data: { email: `images-${randomUUID()}@test.local`, passwordHash: "x" } });
  made.push(user.id);
  return user.id;
};
after(async () => {
  for (const row of await prisma.attachment.findMany({ where: { userId: { in: made } } })) await deleteAttachment(row.storageKey);
  await prisma.user.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});
const note = async (userId: string, more: { deletedAt?: Date; locked?: boolean } = {}) =>
  (await prisma.note.create({ data: { userId, title: "Host", content: "", ...more } })).id;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const upload = (bytes: Uint8Array, type = "image/png", name = "cell.png") => new File([bytes as BlobPart], name, { type });
const rows = (noteId: string) => prisma.attachment.findMany({ where: { noteId } });

test("an image is stored under the caller's note, with its bytes", async () => {
  const me = await newUser();
  const id = await note(me);
  const saved = await attachFile(me, id, upload(PNG), { imageOnly: true });
  const [row] = await rows(id);
  assert.equal(saved.id, row.id);
  assert.deepEqual([row.userId, row.filename, row.mimeType, row.byteSize], [me, "cell.png", "image/png", PNG.length]);
  assert.deepEqual(new Uint8Array(await getAttachment(row.storageKey)), PNG);
});

test("another account's note, a note in the trash and a locked note take nothing", async () => {
  const me = await newUser();
  const other = await newUser();
  for (const [id, code] of [
    [await note(other), "RESOURCE_NOT_FOUND"],
    [await note(me, { deletedAt: new Date() }), "RESOURCE_NOT_FOUND"],
    [await note(me, { locked: true }), "FORBIDDEN"],
  ]) {
    await assert.rejects(attachFile(me, id, upload(PNG), { imageOnly: true }), { code });
    assert.equal((await rows(id)).length, 0);
  }
});

test("a file that says it is an image and is not is refused, on both ways in", async () => {
  const me = await newUser();
  const id = await note(me);
  const html = new TextEncoder().encode("<html><script>alert(1)</script></html>");
  for (const imageOnly of [true, false]) await assert.rejects(attachFile(me, id, upload(html), { imageOnly }), { code: "VALIDATION_ERROR" });
  assert.equal((await rows(id)).length, 0);
});

test("an image with the wrong ending is stored as what it is", async () => {
  const me = await newUser();
  const id = await note(me);
  await attachFile(me, id, upload(JPEG), { imageOnly: true });
  const [row] = await rows(id);
  assert.equal(row.mimeType, "image/jpeg");
  assert.match(row.storageKey, /\.jpg$/);
});

test("a PDF may be attached but not put in the text; an SVG or an empty file may be neither", async () => {
  const me = await newUser();
  const id = await note(me);
  const pdf = upload(new TextEncoder().encode("%PDF-1.7"), "application/pdf", "a.pdf");
  await assert.rejects(attachFile(me, id, pdf, { imageOnly: true }), { code: "VALIDATION_ERROR" });
  await attachFile(me, id, pdf);
  const tooLarge = new Uint8Array(10 * 1024 * 1024 + 1);
  tooLarge.set(PNG); // a real image but for its size
  for (const bad of [upload(PNG, "image/svg+xml"), upload(new Uint8Array()), upload(tooLarge)])
    await assert.rejects(attachFile(me, id, bad), { code: "VALIDATION_ERROR" });
  assert.equal((await rows(id)).length, 1);
});

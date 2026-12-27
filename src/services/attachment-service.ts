import "server-only";
import { AppError } from "@/lib/api-response";
import { deleteAttachment, getAttachment, isAllowedType, putAttachment } from "@/lib/attachment-store";
import { MAX_ATTACHMENT_BYTES, sniffImage } from "@/lib/attachment-types";
import { NOT_AN_IMAGE } from "@/lib/note-images";
import { cleanReadText } from "@/lib/read-text";
import type { Reader } from "@/lib/text-reader";
import { deleteEntityEmbeddings, indexEntity } from "@/lib/vector";
import * as attachmentRepository from "@/repositories/attachment-repository";
import { getNote } from "@/repositories/note-repository";

/**
 * Stores a file with one of the caller's notes: the Files tab and an image put in the text both come through here.
 * The type a browser sends is a claim, so an image is stored as what its bytes are, and refused when they are not one.
 */
export async function attachFile(
  userId: string,
  noteId: string,
  file: File,
  options: { imageOnly?: boolean } = {},
): Promise<{ id: string; filename: string; mimeType: string }> {
  if (file.size === 0) throw new AppError("VALIDATION_ERROR", "That file is empty.");
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new AppError("VALIDATION_ERROR", `That file is over the ${MAX_ATTACHMENT_BYTES / (1024 * 1024)}MB limit.`);
  }
  if (!isAllowedType(file.type)) {
    throw new AppError("VALIDATION_ERROR", options.imageOnly ? NOT_AN_IMAGE : "Images, PDFs and plain text files can be attached.");
  }
  const claimsImage = file.type.startsWith("image/");
  if (options.imageOnly && !claimsImage) throw new AppError("VALIDATION_ERROR", NOT_AN_IMAGE);

  // The note must be the caller's own: the id came from the browser.
  const note = await getNote(userId, noteId);
  if (!note) throw new AppError("RESOURCE_NOT_FOUND", "That note no longer exists.");
  // A file attached to a locked note would sit on the disk unencrypted beside a note that is not.
  if (note.locked) throw new AppError("FORBIDDEN", "This note is locked, so files cannot be attached. Remove the lock first.");

  const bytes = new Uint8Array(await file.arrayBuffer());
  const mimeType = claimsImage ? sniffImage(bytes) : file.type;
  if (mimeType === null) throw new AppError("VALIDATION_ERROR", "That file is not an image, whatever its name says.");

  const storageKey = await putAttachment(bytes, mimeType);
  try {
    const row = await attachmentRepository.createAttachment(userId, {
      noteId: note.id,
      filename: file.name.slice(0, 200),
      mimeType,
      byteSize: bytes.length,
      storageKey,
    });
    return { id: row.id, filename: row.filename, mimeType };
  } catch (error) {
    await deleteAttachment(storageKey); // no row will ever name it
    throw error;
  }
}

async function livePhoto(userId: string, attachmentId: string) {
  const row = await attachmentRepository.getLiveFile(userId, attachmentId);
  if (!row) throw new AppError("RESOURCE_NOT_FOUND", "That photo is gone.");
  if (!row.mimeType.startsWith("image/")) throw new AppError("VALIDATION_ERROR", "Only the text in photos can be read.");
  return row;
}

/** Makes a photo's words findable under its note. As with a note's own text, a failure leaves nothing behind rather than old words. */
export async function indexPhoto(userId: string, photo: { id: string; noteId: string; readText: string | null }): Promise<boolean> {
  try {
    await indexEntity(userId, "note", photo.noteId, photo.readText ?? "", { attachmentId: photo.id });
    return true;
  } catch (error) {
    console.error(`[WARN] Failed to index photo ${photo.id}:`, error);
    await deleteEntityEmbeddings(userId, "note", photo.noteId, photo.id).catch(() => {});
    return false;
  }
}

export async function indexNotePhotos(userId: string, noteId: string): Promise<void> {
  for (const photo of await attachmentRepository.listForNote(userId, noteId)) {
    if (photo.readText) await indexPhoto(userId, photo);
  }
}

/** Indexes what is stored now: the photo may have been corrected, moved or removed since it was read. */
async function indexStored(userId: string, attachmentId: string): Promise<void> {
  const now = await attachmentRepository.getLiveFile(userId, attachmentId);
  if (now) await indexPhoto(userId, now);
}

/** Reads the words in one of the caller's photos and keeps them with it. A photo that already has words is left alone. */
export async function readPhoto(userId: string, attachmentId: string, reader: Reader): Promise<void> {
  const photo = await livePhoto(userId, attachmentId);
  if (photo.readText) return;
  try {
    const { pages } = await reader(await getAttachment(photo.storageKey));
    await attachmentRepository.recordReading(userId, photo.id, cleanReadText(pages.join("\n\n")));
  } catch (error) {
    await attachmentRepository.recordReading(userId, photo.id, null);
    throw error;
  }
  await indexStored(userId, photo.id);
}

/** The person's own version of the words. Empty means there is nothing worth finding in the photo. */
export async function savePhotoText(userId: string, attachmentId: string, text: string): Promise<void> {
  const photo = await livePhoto(userId, attachmentId);
  await attachmentRepository.setReadText(userId, photo.id, cleanReadText(text));
  await indexStored(userId, photo.id);
}

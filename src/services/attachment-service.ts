import "server-only";
import { AppError } from "@/lib/api-response";
import { deleteAttachment, isAllowedType, putAttachment } from "@/lib/attachment-store";
import { MAX_ATTACHMENT_BYTES, sniffImage } from "@/lib/attachment-types";
import { NOT_AN_IMAGE } from "@/lib/note-images";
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
): Promise<{ id: string; filename: string }> {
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
    return { id: row.id, filename: row.filename };
  } catch (error) {
    await deleteAttachment(storageKey); // no row will ever name it
    throw error;
  }
}

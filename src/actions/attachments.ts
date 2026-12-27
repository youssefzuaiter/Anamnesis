"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireUserId } from "@/lib/session";
import { type ApiResponse, ok, fail, toApiResponse } from "@/lib/api-response";
import { deleteAttachment } from "@/lib/attachment-store";
import { imageMarkdown } from "@/lib/note-images";
import { MAX_READ_TEXT } from "@/lib/read-text";
import { textReader } from "@/lib/text-reader";
import { attachFile, readPhoto, savePhotoText } from "@/services/attachment-service";
import * as attachmentRepository from "@/repositories/attachment-repository";

/** Reads a new photo's words once the upload has been answered. The photo is stored either way, and the Files tab says what became of it. */
function readLater(userId: string, file: { id: string; mimeType: string }) {
  const reader = textReader();
  if (!reader || !file.mimeType.startsWith("image/")) return;
  after(() => readPhoto(userId, file.id, reader).catch((error) => console.error(`[WARN] Photo ${file.id} was not read:`, error)));
}

export async function uploadAttachmentAction(
  noteId: string,
  _prevState: ApiResponse<null> | null,
  formData: FormData,
): Promise<ApiResponse<null>> {
  const parsedId = z.uuid().safeParse(noteId);
  if (!parsedId.success) return fail("VALIDATION_ERROR", "Unknown note.");

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return fail("VALIDATION_ERROR", "Choose a file to attach.");
  }

  try {
    const userId = await requireUserId();
    readLater(userId, await attachFile(userId, parsedId.data, file));
  } catch (error) {
    return toApiResponse(error);
  }

  revalidatePath(`/notes/${parsedId.data}`);
  return ok(null);
}

/** Stores an image pasted or dropped into a note's text and answers with the Markdown that shows it. The text itself is not saved. */
export async function uploadNoteImageAction(noteId: string, formData: FormData): Promise<ApiResponse<{ markdown: string }>> {
  const parsedId = z.uuid().safeParse(noteId);
  if (!parsedId.success) return fail("VALIDATION_ERROR", "Unknown note.");
  // A forged call may send anything as the form.
  const file = formData instanceof FormData ? formData.get("file") : null;
  if (!(file instanceof File)) return fail("VALIDATION_ERROR", "Choose an image.");

  try {
    const userId = await requireUserId();
    const saved = await attachFile(userId, parsedId.data, file, { imageOnly: true });
    readLater(userId, saved);
    revalidatePath(`/notes/${parsedId.data}`);
    return ok({ markdown: imageMarkdown(saved.filename, saved.id) });
  } catch (error) {
    return toApiResponse(error);
  }
}

/** "Read the text" on a photo that was not read when it was added. */
export async function readPhotoAction(attachmentId: string): Promise<ApiResponse<null>> {
  const parsed = z.uuid().safeParse(attachmentId);
  if (!parsed.success) return fail("VALIDATION_ERROR", "Unknown photo.");
  try {
    const userId = await requireUserId();
    const reader = textReader();
    if (!reader) return fail("INTEGRATION_ERROR", "Reading text from photos is not set up.");
    await readPhoto(userId, parsed.data, reader);
    return ok(null);
  } catch (error) {
    return toApiResponse(error);
  }
}

export async function savePhotoTextAction(attachmentId: string, text: string): Promise<ApiResponse<null>> {
  const parsed = z.object({ id: z.uuid(), text: z.string().max(MAX_READ_TEXT) }).safeParse({ id: attachmentId, text });
  if (!parsed.success) return fail("VALIDATION_ERROR", `The text of a photo can be up to ${MAX_READ_TEXT.toLocaleString("en-US")} characters.`);
  try {
    await savePhotoText(await requireUserId(), parsed.data.id, parsed.data.text);
    return ok(null);
  } catch (error) {
    return toApiResponse(error);
  }
}

export async function deleteAttachmentAction(
  attachmentId: string,
): Promise<ApiResponse<null>> {
  const parsed = z.uuid().safeParse(attachmentId);
  if (!parsed.success) return fail("VALIDATION_ERROR", "Unknown attachment.");

  try {
    const userId = await requireUserId();
    const row = await attachmentRepository.deleteAttachmentRow(
      userId,
      parsed.data,
    );
    if (!row) return fail("RESOURCE_NOT_FOUND", "That attachment is gone.");

    // Row first, then bytes: an orphaned file wastes disk, an orphaned row
    // shows the user a download that 404s.
    await deleteAttachment(row.storageKey);
    revalidatePath(`/notes/${row.noteId}`);
  } catch (error) {
    return toApiResponse(error);
  }

  return ok(null);
}

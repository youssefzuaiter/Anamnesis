"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import { type ApiResponse, ok, fail, toApiResponse } from "@/lib/api-response";
import { deleteAttachment } from "@/lib/attachment-store";
import { imageMarkdown } from "@/lib/note-images";
import { attachFile } from "@/services/attachment-service";
import * as attachmentRepository from "@/repositories/attachment-repository";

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
    await attachFile(await requireUserId(), parsedId.data, file);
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
    const saved = await attachFile(await requireUserId(), parsedId.data, file, { imageOnly: true });
    revalidatePath(`/notes/${parsedId.data}`);
    return ok({ markdown: imageMarkdown(saved.filename, saved.id) });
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

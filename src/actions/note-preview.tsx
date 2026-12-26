"use server";

import type { ReactNode } from "react";
import { z } from "zod";
import { citationContext } from "@/components/note-citations";
import { NoteContent } from "@/components/note-content";
import { type ApiResponse, fail, ok, toApiResponse } from "@/lib/api-response";
import type { Problem } from "@/lib/live-preview";
import { MAX_NOTE_LENGTH } from "@/lib/see-also";
import { requireUserId } from "@/lib/session";
import { readingContext } from "@/services/note-render-service";

const textSchema = z.string().max(MAX_NOTE_LENGTH);

/**
 * Unsaved text drawn as its page would be. It reads the caller's notes and references and writes nothing: the text is
 * neither stored nor logged. Drawing it here keeps the maths and code renderers out of the browser.
 */
export async function previewNoteAction(text: string): Promise<ApiResponse<{ body: ReactNode; problems: Problem[] }>> {
  try {
    const userId = await requireUserId();
    const parsed = textSchema.safeParse(text);
    if (!parsed.success) return fail("VALIDATION_ERROR", "This text is too long to preview.");

    const { links, embeds, references, cited } = await readingContext(userId, parsed.data);
    const problems: Problem[] = [];
    // Called, not placed as an element: `problems` is only filled once it has been drawn.
    const body = await NoteContent({
      content: parsed.data,
      links,
      embeds,
      anchors: false,
      citations: citationContext(references.map((fields) => ({ id: fields.id, fields })), cited),
      problems,
    });
    return ok({ body, problems });
  } catch (error) {
    return toApiResponse(error);
  }
}

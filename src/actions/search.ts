"use server";

import { z } from "zod";
import { requireUserId } from "@/lib/session";
import { type ApiResponse, ok, toApiResponse } from "@/lib/api-response";
import { quickSearch, type SearchHit } from "@/repositories/search-repository";
import { suggestTitles } from "@/services/link-title-service";
import type { LinkTitle } from "@/lib/link-suggest";

const querySchema = z.string().max(200);

export async function quickSearchAction(
  query: string,
): Promise<ApiResponse<SearchHit[]>> {
  try {
    const userId = await requireUserId();
    const parsed = querySchema.safeParse(query);
    if (!parsed.success) return ok([]);

    return ok(await quickSearch(userId, parsed.data));
  } catch (error) {
    return toApiResponse(error);
  }
}

const exceptSchema = z.uuid().nullable();

/** The caller's note titles for a `[[link]]` being typed in the note `exceptId` (null for a new note). */
export async function suggestTitlesAction(query: string, exceptId: string | null): Promise<ApiResponse<LinkTitle[]>> {
  try {
    const userId = await requireUserId();
    const text = querySchema.safeParse(query);
    const except = exceptSchema.safeParse(exceptId);
    if (!text.success || !except.success) return ok([]);

    return ok(await suggestTitles(userId, text.data, except.data));
  } catch (error) {
    return toApiResponse(error);
  }
}

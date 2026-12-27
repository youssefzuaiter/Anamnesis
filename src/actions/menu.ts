"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ApiResponse, ok, fail, toApiResponse } from "@/lib/api-response";
import { CAN_HIDE, parseHidden } from "@/lib/menu";
import { requireUserId } from "@/lib/session";
import { emptyPages, setHiddenPages } from "@/repositories/menu-repository";

const hiddenSchema = z.array(z.enum(CAN_HIDE)).max(CAN_HIDE.length);

/** Stores the whole list of pages the signed-in account leaves out of its menu. The account is the session's. */
export async function setHiddenPagesAction(pages: unknown): Promise<ApiResponse<null>> {
  const parsed = hiddenSchema.safeParse(pages);
  if (!parsed.success) return fail("VALIDATION_ERROR", "That is not a page that can be hidden.");
  try {
    await setHiddenPages(await requireUserId(), parseHidden(parsed.data));
    revalidatePath("/", "layout");
    return ok(null);
  } catch (error) {
    return toApiResponse(error);
  }
}

/** Asked when the menu editor opens, so that no page load pays for it. */
export async function emptyPagesAction(): Promise<ApiResponse<string[]>> {
  try {
    return ok(await emptyPages(await requireUserId()));
  } catch (error) {
    return toApiResponse(error);
  }
}

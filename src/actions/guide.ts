"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ApiResponse, ok, fail, toApiResponse } from "@/lib/api-response";
import { AREA_SETTINGS } from "@/lib/areas";
import { requireUserId } from "@/lib/session";
import * as guideService from "@/services/guide-service";

const startSchema = z.strictObject({ area: z.enum(AREA_SETTINGS), withSample: z.boolean() });

/** Every action here acts on the session's own account and takes no id from the browser. */
async function act<T>(work: (userId: string) => Promise<T>): Promise<ApiResponse<T>> {
  try {
    const data = await work(await requireUserId());
    // The menu, its counts and the assistant's questions are in the shared layout.
    revalidatePath("/", "layout");
    return ok(data);
  } catch (error) {
    return toApiResponse(error);
  }
}

function indexLater(userId: string, ids: string[]) {
  if (ids.length > 0) after(() => guideService.indexSample(userId, ids).catch((error) => console.error("[WARN] Failed to index the sample data:", error)));
}

export async function startGuideAction(input: unknown): Promise<ApiResponse<null>> {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION_ERROR", "Choose School, Work or Both.");
  return act(async (userId) => {
    indexLater(userId, await guideService.startGuide(userId, parsed.data.area, parsed.data.withSample));
    return null;
  });
}

export async function addSampleAction(): Promise<ApiResponse<null>> {
  return act(async (userId) => {
    const { areas } = await guideService.getGuideState(userId);
    indexLater(userId, await guideService.addSample(userId, areas));
    return null;
  });
}

export async function removeSampleAction(keepEdited: unknown): Promise<ApiResponse<{ removed: string; kept: number }>> {
  const parsed = z.boolean().safeParse(keepEdited);
  if (!parsed.success) return fail("VALIDATION_ERROR", "Say whether to keep what you edited.");
  return act((userId) => guideService.removeSample(userId, parsed.data));
}

export async function keepSampleAction(): Promise<ApiResponse<null>> {
  return act(async (userId) => {
    await guideService.keepSample(userId);
    return null;
  });
}

export async function setGuideHiddenAction(hidden: unknown): Promise<ApiResponse<null>> {
  const parsed = z.boolean().safeParse(hidden);
  if (!parsed.success) return fail("VALIDATION_ERROR", "Choose whether to show the first steps.");
  return act(async (userId) => {
    await guideService.setGuideHidden(userId, parsed.data);
    return null;
  });
}

export async function openPracticeAction(): Promise<ApiResponse<{ noteId: string }>> {
  return act(async (userId) => {
    const { noteId, added } = await guideService.openPractice(userId);
    indexLater(userId, added);
    return { noteId };
  });
}

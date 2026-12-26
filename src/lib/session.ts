import "server-only";
import { auth } from "@/auth";
import { AppError } from "@/lib/api-response";
import { accountOf } from "@/lib/session-check";

/** Null when nobody is signed in; throws when the database could not say. */
export async function getSessionUserId(): Promise<string | null> {
  return accountOf(await auth());
}

/**
 * The only sanctioned source of a userId for queries. Never accept one from the
 * client — every repository call must scope to the value this returns.
 */
export async function requireUserId(): Promise<string> {
  const userId = await getSessionUserId();
  if (!userId) {
    throw new AppError("AUTH_REQUIRED", "You must be signed in to do that.");
  }
  return userId;
}

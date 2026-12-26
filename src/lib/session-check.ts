import { AppError } from "@/lib/api-response";

type Token = { sub?: string; sid?: unknown; unchecked?: unknown };

/**
 * What a sign-in token is worth right now. Null: that session was ended. When the check itself fails (the database is down or restarting), the
 * token is kept but marked `unchecked`. Without the mark Auth.js reports "no session", which the app takes for signed out, so an outage sent a
 * signed-in person to the sign-in page.
 */
export async function checkToken<T extends Token>(token: T, isValid: (claim: { userId: unknown; sessionId: unknown }) => Promise<boolean>): Promise<T | null> {
  let valid: boolean;
  try {
    valid = await isValid({ userId: token.sub, sessionId: token.sid });
  } catch (error) {
    console.error("[ERROR] Could not check a session:", error);
    return { ...token, unchecked: true };
  }
  if (!valid) return null;
  const checked = { ...token };
  delete checked.unchecked;
  return checked;
}

/** The session the app sees. An unchecked one names nobody, so code that only looks for an account id treats it as signed out, never as signed in. */
export function sessionFor<S extends { user?: object; expires: string }>(session: S, token: Token): S {
  if (token.unchecked) return { expires: session.expires, unchecked: true } as unknown as S;
  return {
    ...session,
    user: { ...session.user, ...(token.sub && { id: token.sub }) },
    ...(typeof token.sid === "string" && { sessionId: token.sid }),
  };
}

/** The account a session is for; null when nobody is signed in. Throws when that could not be checked, so an outage is not taken for signed out. */
export function accountOf(session: { user?: { id?: string }; unchecked?: boolean } | null): string | null {
  if (session?.unchecked) throw new AppError("INTEGRATION_ERROR", "The database is not answering. Nothing was changed; try again in a moment.");
  return session?.user?.id ?? null;
}

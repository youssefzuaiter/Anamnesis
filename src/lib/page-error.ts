import { sectionFor } from "@/lib/missing-page";

const OUTDATED = /failed to load chunk|loading chunk \S+ failed|server action .* was not found on the server/i;

/**
 * Whether the page asked for a file or an action the server did not have. The usual cause is a tab opened before an update (the app updates
 * itself while tabs are open); a dropped connection looks the same. Drawing the page again fails the same way, and loading it again works.
 */
export function isOutdatedPage(error: unknown): boolean {
  return error instanceof Error && (error.name === "ChunkLoadError" || OUTDATED.test(error.message));
}

/** The number the server's log has for this error. The error's message is never shown: outside production it can hold details of the database. */
export function errorReference(error: unknown): string | null {
  const digest = (error as { digest?: unknown } | null | undefined)?.digest;
  return typeof digest === "string" && /^[\w@-]{1,40}$/.test(digest) ? digest : null;
}

/** Somewhere that may still work: the list the page belongs to, or Today if that list is the page. Null on Today itself. */
export function wayOut(pathname: string): { href: string; label: string } | null {
  const path = pathname.replace(/\/+$/, "");
  if (path === "") return null;
  const section = sectionFor(path);
  return section && section.href !== path ? section : { href: "/", label: "Today" };
}

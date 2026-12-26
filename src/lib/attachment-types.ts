// What may be attached, as one table that the upload, the download and the vault share. Pure: no
// Prisma, no filesystem, no `server-only`, so client code and unit tests can read it.

/** The most one attachment may be: also what one zip entry may unpack to. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/**
 * Mime type to the extension a stored file gets. Anything the browser could execute in this
 * origin (HTML, SVG, scripts) is deliberately absent, so a stored file can never become script
 * running as the signed-in user. The object has no prototype: the type of an upload comes from
 * the browser, which sends any string, and `"toString" in {}` is true.
 */
export const ATTACHMENT_TYPES: Record<string, string> = Object.assign(Object.create(null), {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
});

const BY_EXTENSION = new Map<string, string>(Object.entries(ATTACHMENT_TYPES).map(([mime, ext]) => [ext, mime]));
BY_EXTENSION.set("jpeg", "image/jpeg");

/** The mime type for a file extension (with or without the dot, any case), or null if it may not be attached. */
export function mimeForExtension(ext: string): string | null {
  return BY_EXTENSION.get(ext.replace(/^\./, "").toLowerCase()) ?? null;
}

const holds = (bytes: Uint8Array, at: number, signature: number[]) => signature.every((byte, i) => bytes[at + i] === byte);
const word = (bytes: Uint8Array, at: number, text: string) => holds(bytes, at, [...text].map((c) => c.charCodeAt(0)));

/** Which of the four image types these bytes begin as, or null. A file's name and the type a browser sends are only claims. */
export function sniffImage(bytes: Uint8Array): string | null {
  if (holds(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (holds(bytes, 0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (word(bytes, 0, "GIF87a") || word(bytes, 0, "GIF89a")) return "image/gif";
  if (word(bytes, 0, "RIFF") && word(bytes, 8, "WEBP")) return "image/webp";
  return null;
}

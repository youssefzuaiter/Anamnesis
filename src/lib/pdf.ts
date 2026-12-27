import "server-only";
import { PDFParse } from "pdf-parse";
import { AppError } from "@/lib/api-response";
import { splitPdfPages } from "@/lib/pdf-pages";
import { scannedText } from "@/lib/read-text";
import type { Reader } from "@/lib/text-reader";

// Matches the Zod cap on Note.content in actions/notes.ts — an imported PDF
// becomes a note, so it is bound by the same limit.
export const MAX_TEXT_LENGTH = 100_000;

/**
 * Validates and caps raw extracted text. Kept separate from the PDF parsing
 * itself so this pure string logic — the empty-text rejection, the
 * truncation marker — is testable without needing a real PDF fixture.
 */
export function normalizeExtractedText(rawText: string): string {
  const text = rawText.trim();

  if (!hasWords(text)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "That PDF has no extractable text — it may be scanned images rather than real text.",
    );
  }

  return text.length > MAX_TEXT_LENGTH
    ? `${text.slice(0, MAX_TEXT_LENGTH)}\n\n[Truncated — the original document continues beyond this point.]`
    : text;
}

/** The reader of PDFs writes a line for every page, so a scan is a text of nothing but those. */
function hasWords(text: string): boolean {
  return splitPdfPages(text)?.some((page) => page.text) ?? text.trim() !== "";
}

/**
 * A PDF's text. A scan has none: `reader` then reads the pictures of its pages (ROADMAP item 87), and without one it is refused rather
 * than saved as an empty note.
 */
export async function extractPdfText(data: Uint8Array, reader: Reader | null = null): Promise<string> {
  let parser: PDFParse | undefined;
  let text: string;
  try {
    parser = new PDFParse({ data: data.slice() }); // it empties the bytes it is given
    text = (await parser.getText()).text;
  } catch {
    throw new AppError("VALIDATION_ERROR", "Could not read that file as a PDF.");
  } finally {
    await parser?.destroy();
  }
  if (hasWords(text) || !reader) return normalizeExtractedText(text);
  const scanned = scannedText(await reader(data));
  if (scanned === null) throw new AppError("VALIDATION_ERROR", "No words were found in that scan.");
  return normalizeExtractedText(scanned);
}

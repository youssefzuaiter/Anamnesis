import "server-only";
import { AppError } from "@/lib/api-response";
import { config } from "@/lib/config";
import { parseReadAnswer, type ReadAnswer } from "@/lib/read-text";

/** Reads the words in a photo or a scanned PDF. Another engine (Tesseract, on a server that is not a Mac) would be another one of these. */
export type Reader = (bytes: Uint8Array) => Promise<ReadAnswer>;

const NOT_RUNNING = "The text reader on the Mac is not running. The file itself is safe; try again later.";
/** Past the service's own limit for one file, with room for a short wait behind another. */
const TIMEOUT_MS = 170_000;

/** The service in `ops/read-text.mjs`, at an address the owner set in the environment: never one from the browser. */
export function readerAt(baseUrl: string): Reader {
  return async (bytes) => {
    let response: Response;
    let body: unknown;
    try {
      response = await fetch(new URL("/read", baseUrl), {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", "X-Anamnesis": "read-text" },
        body: bytes as BodyInit,
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      body = await response.json();
    } catch (error) {
      throw new AppError("INTEGRATION_ERROR", NOT_RUNNING, error);
    }
    if (response.status === 422) throw new AppError("VALIDATION_ERROR", "The text in that file could not be read.");
    const answer = response.ok ? parseReadAnswer(body) : null;
    if (!answer) throw new AppError("INTEGRATION_ERROR", NOT_RUNNING);
    return answer;
  };
}

/** The configured reader, or null when none is set up: photos are then kept as they always were, without their words. */
export const textReader = (): Reader | null => (config.READ_TEXT_URL ? readerAt(config.READ_TEXT_URL) : null);

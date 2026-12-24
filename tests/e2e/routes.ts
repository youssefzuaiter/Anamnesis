import { readdirSync } from "node:fs";
import path from "node:path";

/** The address of every page under `appDir`, with `id` standing in for each parameter. Read from the folders, so a new page is never forgotten. */
export function pageRoutes(appDir: string, id: string): string[] {
  return readdirSync(appDir, { recursive: true, encoding: "utf8" })
    .filter((file) => path.basename(file) === "page.tsx")
    .map((file) => {
      const parts = path.dirname(file).split(path.sep).filter((part) => part !== "." && !/^\(.*\)$/.test(part));
      return "/" + parts.map((part) => (/^\[.*\]$/.test(part) ? id : part)).join("/");
    })
    .sort();
}

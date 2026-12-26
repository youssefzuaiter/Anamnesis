import { scanFences } from "@/lib/markdown-fences";
import { stripBlockMarker } from "@/lib/note-places";

// The rules of the preview beside a note's text box. Pure: no React, no DOM. Lines are counted from 1, as the
// Markdown parser counts them.

export type EditorView = "write" | "both" | "read";

/** Something the reading view cannot show properly. `text` is the title inside a link with no note. */
export type Problem = { kind: "formula" | "link"; line: number; text: string };

/** The line a caret at `offset` is on. */
export function lineAt(text: string, offset: number): number {
  let line = 1;
  for (let at = text.indexOf("\n"); at >= 0 && at < offset; at = text.indexOf("\n", at + 1)) line++;
  return line;
}

/** Where `line` starts; the end of the text when there is no such line. */
export function lineStart(text: string, line: number): number {
  let start = 0;
  for (let n = 1; n < line; n++) {
    const at = text.indexOf("\n", start);
    if (at < 0) return text.length;
    start = at + 1;
  }
  return start;
}

/** Where `line` of `from` is in `to`, the same text edited in one place: the preview is a moment behind the typing. */
export function movedLine(from: string, to: string, line: number): number {
  if (from === to) return line;
  const a = from.split("\n");
  const b = to.split("\n");
  const shorter = Math.min(a.length, b.length);
  let same = 0;
  while (same < shorter && a[same] === b[same]) same++;
  if (line <= same) return line;
  let tail = 0;
  while (tail < shorter - same && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  if (line > a.length - tail) return line + b.length - a.length;
  return Math.max(1, Math.min(line, b.length - tail + (tail > 0 ? 1 : 0), b.length));
}

// Quote marks and list markers, then the box. Each round of the group takes one marker, so this is linear.
const TASK = /^((?:[ \t]*(?:>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t])))+[ \t]+)\[([ xX])\](?=[ \t]|$)/;
const LIST_MARK = /(?:[-*+]|\d[.)])[ \t]+$/;

function taskOn(line: string | undefined): { before: string; after: string } | null {
  const match = line === undefined ? null : TASK.exec(line);
  if (!match || !LIST_MARK.test(match[1])) return null;
  return { before: match[1], after: line!.slice(match[0].length) };
}

/**
 * `text` with the task on `line` of the previewed text (`shown`) ticked or not. Null when that task is no longer
 * there, so a press on an out-of-date preview never changes another line.
 */
export function setTask(shown: string, text: string, line: number, done: boolean): string | null {
  const wanted = taskOn(shown.split("\n")[line - 1]);
  const lines = text.split("\n");
  const at = movedLine(shown, text, line) - 1;
  const found = taskOn(lines[at]);
  if (!wanted || !found || wanted.before !== found.before || wanted.after !== found.after) return null;
  lines[at] = `${found.before}[${done ? "x" : " "}]${found.after}`;
  return lines.join("\n");
}

export type OutlineEntry = { level: number; text: string; line: number };

const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*)$/;

/** The headings written with `#`, outside code, in order. Read from the text, so the outline needs no preview. */
export function outlineOf(content: string): OutlineEntry[] {
  const lines = content.split("\n");
  const { inFence } = scanFences(lines);
  const entries: OutlineEntry[] = [];
  lines.forEach((line, i) => {
    const match = inFence[i] ? null : HEADING.exec(line);
    if (!match) return;
    const words = stripBlockMarker(match[2].trimEnd()).text.split(/[ \t]+/);
    if (/^#+$/.test(words[words.length - 1])) words.pop();
    const text = words.join(" ").replaceAll("[[", "").replaceAll("]]", "").trim();
    if (text !== "") entries.push({ level: match[1].length, text, line: i + 1 });
  });
  return entries;
}

/** One label for each kind of problem there is. */
export function problemLabels(problems: readonly Problem[]): { kind: Problem["kind"]; label: string }[] {
  const formulas = problems.filter((p) => p.kind === "formula");
  const links = problems.filter((p) => p.kind === "link");
  const labels: { kind: Problem["kind"]; label: string }[] = [];
  if (formulas.length > 0)
    labels.push({ kind: "formula", label: formulas.length === 1 ? "1 formula cannot be read" : `${formulas.length} formulas cannot be read` });
  if (links.length > 0)
    labels.push({ kind: "link", label: links.length === 1 ? `No note is called “${links[0].text}” yet` : `${links.length} links have no note yet` });
  return labels;
}

/** The line of the next problem of this kind after the caret's, going round. */
export function nextProblem(problems: readonly Problem[], kind: Problem["kind"], after: number): number {
  const lines = problems.filter((p) => p.kind === kind).map((p) => p.line);
  return lines.find((line) => line > after) ?? lines[0] ?? 1;
}

export function nextView(view: EditorView, wide: boolean): EditorView {
  const order: EditorView[] = wide ? ["write", "both", "read"] : ["write", "read"];
  return order[(order.indexOf(view) + 1) % order.length];
}

export const PREFS_KEY = "anamnesis-editor-view";
/** Whether a wide screen starts side by side, and how much of the width the text gets, in percent. */
export type EditorPrefs = { both: boolean; split: number };
export const MIN_SPLIT = 30;
export const MAX_SPLIT = 70;

export const clampSplit = (split: number): number =>
  Number.isFinite(split) ? Math.min(MAX_SPLIT, Math.max(MIN_SPLIT, Math.round(split))) : 50;

export function parsePrefs(raw: string | null): EditorPrefs {
  let found: Partial<Record<keyof EditorPrefs, unknown>> | null = null;
  try {
    found = raw === null ? null : JSON.parse(raw);
  } catch {
    // Not ours, or cut short: the defaults.
  }
  return {
    both: typeof found?.both === "boolean" ? found.both : true,
    split: typeof found?.split === "number" ? clampSplit(found.split) : 50,
  };
}

/** `x` carried along the line through `points`, which are in rising order. */
export function interpolate(points: readonly (readonly [number, number])[], x: number): number {
  if (points.length === 0) return 0;
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (x > x1) continue;
    const [x0, y0] = points[i - 1];
    return x1 === x0 ? y1 : y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return points[points.length - 1][1];
}

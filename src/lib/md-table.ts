import { scanFences } from "@/lib/markdown-fences";

// Reading and writing a GitHub-style Markdown table, so a table can be edited as a
// grid while the note stays plain text. Pure: no React, no DOM.
//
// A table is a header row, a delimiter row (`| --- | :-: |`) and body rows. A pipe
// inside a cell is written `\|`. The editor only offers tables up to
// MAX_TABLE_ROWS by MAX_TABLE_COLS; a bigger one stays plain text (never cut).

export const MAX_TABLE_ROWS = 50; // including the header row
export const MAX_TABLE_COLS = 12;

export type Align = "left" | "center" | "right" | null;
export type MdTable = {
  aligns: Align[];
  /** rows[0] is the header; every row has one cell per column. */
  rows: string[][];
};

const DELIMITER_CELL = /^:?-+:?$/;

/**
 * Cells of one table line. A leading and a trailing pipe are optional; `\|` is a
 * pipe inside a cell. One left-to-right pass, so it is linear in the line.
 */
function splitRow(line: string): string[] {
  const s = line.trim();
  const cells: string[] = [];
  let cell = "";
  let endedWithPipe = false;
  for (let i = s[0] === "|" ? 1 : 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\" && s[i + 1] === "|") {
      cell += "|";
      i++;
      endedWithPipe = false;
    } else if (c === "|") {
      cells.push(cell.trim());
      cell = "";
      endedWithPipe = true;
    } else {
      cell += c;
      endedWithPipe = false;
    }
  }
  if (!endedWithPipe) cells.push(cell.trim());
  return cells;
}

function isDelimiterRow(line: string): boolean {
  if (!line.includes("|") || !line.includes("-")) return false;
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((c) => DELIMITER_CELL.test(c));
}

function alignOf(cell: string): Align {
  const left = cell.startsWith(":");
  const right = cell.endsWith(":");
  if (left && right) return "center";
  if (left) return "left";
  if (right) return "right";
  return null;
}

/** The table in `text`, or null if it is not one or is over the size the editor takes. */
export function parseTable(text: string): MdTable | null {
  const lines = text
    .split("\n")
    .map((l) => l.replace(/\r$/, ""))
    .filter((l) => l.trim() !== "");
  if (lines.length < 2 || !lines[0].includes("|") || !isDelimiterRow(lines[1])) return null;
  if (lines.length - 1 > MAX_TABLE_ROWS) return null; // the delimiter line is not a row

  const header = splitRow(lines[0]);
  const delimiter = splitRow(lines[1]);
  const width = header.length;
  if (width < 1 || width > MAX_TABLE_COLS || delimiter.length !== width) return null;

  const rows = [header];
  for (const line of lines.slice(2)) {
    const cells = splitRow(line).slice(0, width);
    while (cells.length < width) cells.push("");
    rows.push(cells);
  }
  return { aligns: delimiter.map(alignOf), rows };
}

function cellText(value: string): string {
  // A pipe becomes `\|` (what splitRow reads back); a backslash is left alone, so a cell round-trips exactly.
  return value.replace(/\r?\n|\r/g, " ").split("|").join("\\|");
}

const DELIMITER_FOR: Record<string, string> = { left: ":--", center: ":-:", right: "--:" };

export function serializeTable(table: MdTable): string {
  const line = (cells: string[]) => `| ${cells.map(cellText).join(" | ")} |`;
  const delimiter = `| ${table.aligns.map((a) => (a ? DELIMITER_FOR[a] : "---")).join(" | ")} |`;
  return [line(table.rows[0]), delimiter, ...table.rows.slice(1).map(line)].join("\n");
}

/** A blank table: a header row of "Column n" and `rows - 1` empty rows. */
export function newTable(rows: number, cols: number): MdTable {
  const header = Array.from({ length: cols }, (_, i) => `Column ${i + 1}`);
  return {
    aligns: Array.from({ length: cols }, () => null),
    rows: [header, ...Array.from({ length: Math.max(0, rows - 1) }, () => Array.from({ length: cols }, () => ""))],
  };
}

/**
 * The table the caret is inside, with the character range it occupies (the lines
 * from the header to the last row, without the final line break). Not inside a
 * fenced code block. Null when the caret is not in a table the editor can open.
 */
export function findTableAt(
  text: string,
  caret: number,
): { from: number; to: number; table: MdTable } | null {
  // The editor asks on every keystroke; most lines are not table rows, so look at the
  // caret's own line before splitting a note of up to 100,000 characters.
  const lineStart = text.lastIndexOf("\n", caret - 1) + 1;
  const lineEnd = text.indexOf("\n", caret);
  if (!text.slice(lineStart, lineEnd === -1 ? text.length : lineEnd).includes("|")) return null;

  const lines = text.split("\n");
  const starts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }

  let at = -1;
  for (let i = 0; i < lines.length; i++) {
    if (caret >= starts[i] && caret <= starts[i] + lines[i].length) {
      at = i;
      break;
    }
  }
  if (at < 0) return null;

  const inFence = scanFences(lines).inFence;
  const isRow = (i: number) => !inFence[i] && lines[i].includes("|") && lines[i].trim() !== "";
  if (!isRow(at)) return null;

  let first = at;
  while (first > 0 && isRow(first - 1)) first--;
  let last = at;
  while (last < lines.length - 1 && isRow(last + 1)) last++;

  if (first + 1 > last || !isDelimiterRow(lines[first + 1])) return null;
  const table = parseTable(lines.slice(first, last + 1).join("\n"));
  if (!table) return null;
  return { from: starts[first], to: starts[last] + lines[last].length, table };
}

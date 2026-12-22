// The board as a picture (ROADMAP item 73): sizes, line breaks and the file name. Pure: no React, no drawing.
// The drawing itself is in components/canvas-image-draw.ts and happens in the browser; nothing is sent anywhere.

import type { Box } from "@/lib/canvas";

/** Phones refuse a drawing surface over about 16.7 million pixels, so a big board is drawn a little smaller than double size. */
export const MAX_IMAGE_PIXELS = 16_000_000;
const MARGIN = 32;

export type Frame = { x: number; y: number; w: number; h: number; scale: number; pxW: number; pxH: number };

/** The part of the board to draw (every card and a margin) and how big to draw it. Null for a board with no cards. */
export function imageFrame(boxes: readonly Box[]): Frame | null {
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((b) => b.x)) - MARGIN;
  const y = Math.min(...boxes.map((b) => b.y)) - MARGIN;
  const w = Math.max(...boxes.map((b) => b.x + b.w)) + MARGIN - x;
  const h = Math.max(...boxes.map((b) => b.y + b.h)) + MARGIN - y;
  const scale = Math.min(2, Math.sqrt(MAX_IMAGE_PIXELS / (w * h)));
  return { x, y, w, h, scale, pxW: Math.floor(w * scale), pxH: Math.floor(h * scale) };
}

/** Breaks text into at most `maxLines` lines no wider than `width`; a word wider than a line is cut, and text left over ends in "…". */
export function wrapText(text: string, width: number, maxLines: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  let line = "";
  let left = false;
  // One word more than could ever fit is enough to know that something is left over.
  const words = text.slice(0, 2000).split(/\s+/).filter(Boolean);
  outer: for (const word of words) {
    const joined = line ? `${line} ${word}` : word;
    if (measure(joined) <= width) {
      line = joined;
      continue;
    }
    if (line) {
      lines.push(line);
      line = "";
      if (lines.length === maxLines) {
        left = true;
        break;
      }
    }
    for (const char of word) {
      if (line && measure(line + char) > width) {
        lines.push(line);
        line = "";
        if (lines.length === maxLines) {
          left = true;
          break outer;
        }
      }
      line += char;
    }
  }
  if (line && !left) lines.push(line);
  if (left) {
    let last = Array.from(lines[maxLines - 1]);
    while (last.length > 0 && measure(`${last.join("")}…`) > width) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last.join("").trimEnd()}…`;
  }
  return lines;
}

/** The middle part of a picture that fills a frame of another shape without stretching it. */
export function coverCrop(w: number, h: number, frameW: number, frameH: number): { sx: number; sy: number; sw: number; sh: number } {
  const scale = Math.max(frameW / w, frameH / h);
  const sw = frameW / scale;
  const sh = frameH / scale;
  return { sx: (w - sw) / 2, sy: (h - sh) / 2, sw, sh };
}

/** The board's name as a file name: the characters Windows, macOS or Linux refuse become spaces. */
export function imageFilename(name: string): string {
  const clean = name.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "");
  return `${clean || "board"}.png`;
}

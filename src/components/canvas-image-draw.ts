import { dueWord, kindWord, lineSegment, type CanvasView, type CardView } from "@/lib/canvas";
import { coverCrop, imageFrame, wrapText } from "@/lib/canvas-image";
import { kindTone } from "@/lib/palette";

/**
 * Draws the board as a PNG in the browser (ROADMAP item 73), in the theme on screen: every card and line, without the selection, the
 * search dimming or the buttons. It repeats the look of `CardBox` by hand, so a change there needs one here. `missing` counts pictures
 * that could not be loaded; their cards are drawn with the file name only.
 */
export async function drawBoard(view: CanvasView): Promise<{ blob: Blob; missing: number }> {
  const frame = imageFrame(view.cards);
  if (!frame) throw new Error("There is nothing on this board to draw.");
  await document.fonts.ready;
  const styles = getComputedStyle(document.documentElement);
  const color = (name: string) => styles.getPropertyValue(`--${name}`).trim();
  const family = getComputedStyle(document.body).fontFamily;

  let missing = 0;
  const pictures = new Map<string, HTMLImageElement>();
  await Promise.all(
    view.cards
      .filter((c) => c.imageUrl && c.state === "ok")
      .map(async (c) => {
        const img = new Image();
        img.src = c.imageUrl as string;
        try {
          await img.decode();
          pictures.set(c.id, img);
        } catch {
          missing += 1;
        }
      }),
  );

  const canvas = document.createElement("canvas");
  canvas.width = frame.pxW;
  canvas.height = frame.pxH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot draw the image.");
  ctx.scale(frame.scale, frame.scale);
  ctx.translate(-frame.x, -frame.y);
  ctx.fillStyle = color("surface-subtle");
  ctx.fillRect(frame.x, frame.y, frame.w, frame.h);
  ctx.textBaseline = "middle";

  const font = (weight: number, size: number) => {
    ctx.font = `${weight} ${size}px ${family}`;
  };
  const box = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  };
  /** Writes wrapped text from `top` down and returns where it ended. */
  const write = (text: string, x: number, top: number, width: number, maxLines: number, lineHeight: number): number => {
    const lines = wrapText(text, width, maxLines, (s) => ctx.measureText(s).width);
    lines.forEach((line, i) => ctx.fillText(line, x, top + lineHeight * (i + 0.5)));
    return top + lineHeight * lines.length;
  };

  const byId = new Map(view.cards.map((c) => [c.id, c]));
  const lines = view.lines.flatMap((l) => {
    const a = byId.get(l.a);
    const b = byId.get(l.b);
    return a && b ? [{ a, b, label: l.label, seg: lineSegment(a, b) }] : [];
  });
  ctx.strokeStyle = color("control");
  ctx.lineWidth = 2;
  for (const { a, b } of lines) {
    ctx.beginPath();
    ctx.moveTo(a.x + a.w / 2, a.y + a.h / 2);
    ctx.lineTo(b.x + b.w / 2, b.y + b.h / 2);
    ctx.stroke();
  }
  for (const { label, seg } of lines) {
    if (!label) continue;
    font(600, 12);
    const [text] = wrapText(label, 110, 1, (s) => ctx.measureText(s).width);
    if (!text) continue;
    const w = ctx.measureText(text).width + 18;
    box(seg.mx - w / 2, seg.my - 10, w, 20, 10);
    ctx.fillStyle = color("surface");
    ctx.fill();
    ctx.strokeStyle = color("border-strong");
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = color("text");
    ctx.fillText(text, seg.mx - w / 2 + 9, seg.my);
  }
  for (const c of view.cards) card(c);

  function card(c: CardView) {
    if (!ctx) return;
    const tone = kindTone(c.kind, c.color);
    const gone = c.state === "gone";
    const x = c.x + 13;
    const width = c.w - 26;
    ctx.save();
    box(c.x + 0.5, c.y + 0.5, c.w - 1, c.h - 1, 12);
    ctx.fillStyle = color(`tone-${tone}-bg`);
    ctx.fill();
    ctx.strokeStyle = color(`tone-${tone}-edge`);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.clip();

    font(700, 12);
    const [word] = wrapText(kindWord(c), c.w - 88, 1, (s) => ctx.measureText(s).width);
    box(x, c.y + 13, ctx.measureText(word).width + 16, 18, 9);
    ctx.fillStyle = color("surface");
    ctx.fill();
    ctx.fillStyle = color(`tone-${tone}-ink`);
    ctx.fillText(word, x + 8, c.y + 22);

    let y = c.y + 41;
    const picture = pictures.get(c.id);
    if (c.kind === "image" && !gone) {
      ctx.save();
      box(x, y, width, 70, 8);
      ctx.fillStyle = color("surface-subtle");
      ctx.fill();
      ctx.clip();
      if (picture && picture.naturalWidth > 0) {
        const k = coverCrop(picture.naturalWidth, picture.naturalHeight, width, 70);
        ctx.drawImage(picture, k.sx, k.sy, k.sw, k.sh, x, y, width, 70);
      }
      ctx.restore();
      y += 76;
    }
    const size = c.kind === "image" && !gone ? 13.5 : 14.5;
    font(c.kind === "text" ? 500 : 700, size);
    ctx.fillStyle = color(gone ? "text-muted" : "text");
    y = write(c.title, x, y, width, c.kind === "text" ? 3 : 2, size * 1.375);

    font(400, 13);
    ctx.fillStyle = color("text-muted");
    if (gone) write("The thing it pointed at is gone.", x, y + 4, width, 2, 18);
    else if (c.kind === "note") {
      const under = c.state === "locked" ? "Text hidden until unlocked." : c.excerpt;
      if (under) write(under, x, y + 4, width, 2, 18);
    } else if (c.kind === "task") {
      const top = y + 7;
      box(x + 0.5, top + 0.5, 15, 15, 4);
      ctx.strokeStyle = color(c.done ? "accent" : "control");
      ctx.stroke();
      if (c.done) {
        ctx.fillStyle = color("accent");
        ctx.fill();
        ctx.fillStyle = color("text-muted");
      }
      ctx.fillText(c.done ? "Done" : dueWord(c.due), x + 22, top + 8);
    }
    ctx.restore();
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("This browser could not make the image.");
  return { blob, missing };
}

/** Hands a file made in the page to the browser's own download. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Where text is drawn in a text box. The box does not say, so a hidden copy of it is measured.

const COPIED = ["font", "letterSpacing", "tabSize", "textIndent", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"] as const;

function copyOf(field: HTMLTextAreaElement): HTMLDivElement {
  const style = getComputedStyle(field);
  const copy = document.createElement("div");
  for (const name of COPIED) copy.style[name] = style[name];
  Object.assign(copy.style, {
    position: "absolute",
    visibility: "hidden",
    top: "0",
    left: "0",
    boxSizing: "border-box",
    width: `${field.clientWidth}px`,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  });
  return copy;
}

/** Where the character at `index` is drawn, from the text box's own corner. */
export function pointIn(field: HTMLTextAreaElement, index: number): { x: number; y: number; line: number } {
  const copy = copyOf(field);
  const mark = document.createElement("span");
  mark.textContent = "\u200b";
  copy.append(field.value.slice(0, index), mark);
  document.body.append(copy);
  const point = {
    x: mark.offsetLeft + field.clientLeft,
    y: mark.offsetTop + field.clientTop - field.scrollTop,
    line: mark.offsetHeight,
  };
  copy.remove();
  return point;
}

/** How far down each line starts, in the text box's scroll distance; one more entry for the end of the last line. */
export function lineTops(field: HTMLTextAreaElement): number[] {
  const copy = copyOf(field);
  const rows = field.value.split("\n").map((line) => {
    const row = document.createElement("div");
    row.textContent = line === "" ? "\u200b" : line;
    return row;
  });
  copy.append(...rows);
  document.body.append(copy);
  const tops = rows.map((row) => row.offsetTop);
  const last = rows[rows.length - 1];
  tops.push(last.offsetTop + last.offsetHeight);
  copy.remove();
  return tops;
}

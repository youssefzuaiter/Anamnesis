import type { Blockquote, Paragraph, PhrasingContent, Root } from "mdast";

// Callouts and toggles in the reading view: a quote whose first line is `[!kind]`
// (Obsidian's syntax, so a note copied there still reads). `> [!note]- Title` is
// a toggle that starts closed, `+` one that starts open. The text stays a quote
// in the note; this only decides how it is drawn. Pure, no React.

export const CALLOUT_KINDS = ["note", "tip", "warning", "danger"] as const;
export type CalloutKind = (typeof CALLOUT_KINDS)[number];

const LABELS: Record<CalloutKind, string> = {
  note: "Note",
  tip: "Tip",
  warning: "Warning",
  danger: "Danger",
};

// Anchored and bounded, so a hostile first line cannot make it slow.
const MARKER = /^\[!(note|tip|warning|danger)\]([+-]?)[ \t]*/i;

type Hast = { hName: string; hProperties: Record<string, string | boolean> };
const withHast = (node: object, data: Hast) => {
  (node as { data?: unknown }).data = data;
};

function transform(quote: Blockquote): void {
  const first = quote.children[0];
  if (first?.type !== "paragraph") return;
  const lead = first.children[0];
  if (lead?.type !== "text") return;
  const match = MARKER.exec(lead.value);
  if (!match) return;

  const kind = match[1].toLowerCase() as CalloutKind;
  const fold = match[2] !== "";
  const open = match[2] === "+";

  // The first line after the marker is the title, the rest of the paragraph the body.
  const inline: PhrasingContent[] = [
    { type: "text", value: lead.value.slice(match[0].length) },
    ...first.children.slice(1),
  ];
  const title: PhrasingContent[] = [];
  const body: PhrasingContent[] = [];
  let broke = false;
  for (const node of inline) {
    if (broke) {
      body.push(node);
    } else if (node.type === "text" && node.value.includes("\n")) {
      const at = node.value.indexOf("\n");
      const head = node.value.slice(0, at);
      const tail = node.value.slice(at + 1);
      if (head) title.push({ type: "text", value: head });
      if (tail) body.push({ type: "text", value: tail });
      broke = true;
    } else if (node.type === "break") {
      broke = true;
    } else if (node.type !== "text" || node.value !== "") {
      title.push(node);
    }
  }

  // The kind is always written as a word, never carried by colour alone.
  const kindMark: PhrasingContent = {
    type: "strong",
    children: [{ type: "text", value: LABELS[kind] }],
  };
  withHast(kindMark, { hName: "span", hProperties: { dataCalloutKind: "" } });

  const heading: Paragraph = { type: "paragraph", children: [kindMark, ...title] };
  withHast(heading, { hName: fold ? "summary" : "div", hProperties: { dataCalloutTitle: "" } });

  const rest: Blockquote["children"] = [heading];
  if (body.length > 0) rest.push({ type: "paragraph", children: body });
  quote.children = [...rest, ...quote.children.slice(1)];

  withHast(quote, {
    hName: fold ? "details" : "div",
    hProperties: { dataCallout: kind, ...(fold && open ? { open: true } : {}) },
  });
}

/** A remark plugin: marks each callout quote so it is drawn as a box or a toggle. */
export function remarkCallouts() {
  return (tree: Root) => {
    // A stack, not recursion: a note can nest quotes thousands deep.
    const stack: unknown[] = [tree];
    while (stack.length > 0) {
      const node = stack.pop() as { type: string; children?: unknown[] };
      if (node.type === "blockquote") transform(node as Blockquote);
      if (node.children) stack.push(...node.children);
    }
  };
}

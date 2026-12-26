import type { Problem } from "@/lib/live-preview";
import { normalizeTitle, wikiLinkPattern } from "@/lib/wiki-links";

// Two rehype plugins for the preview beside the text box: they run around the reading view's own plugins, so what is
// drawn stays the same and only says where it came from.

type Position = { start: { line: number }; end: { line: number } };
type HNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HNode[];
  position?: Position;
};
type Report = { source?: string; line?: number; ancestors?: HNode[] };

const lines = (at: Position) => ({ dataLine: at.start.line, dataEnd: at.end.line });

const LISTS = new Set(["ul", "ol"]);
const textOf = (node: HNode): string => {
  if (node.type === "text") return node.value ?? "";
  return LISTS.has(node.tagName ?? "") ? "" : (node.children ?? []).map(textOf).join("");
};

/** Must run first, while every element still has its position: each block is put in a box that says which lines it is. */
export function markLines() {
  return (tree: HNode) => {
    const items = (node: HNode, item: HNode | null) => {
      let inside = item;
      if (node.tagName === "li" && node.position) {
        inside = node;
        node.properties = { ...node.properties, ...lines(node.position) };
      }
      if (node.tagName === "input" && inside?.position) {
        node.properties = {
          type: "checkbox",
          checked: node.properties?.checked === true,
          dataTaskLine: inside.position.start.line,
          ariaLabel: textOf(inside).trim().replace(/\s+/g, " ") || "Task",
        };
      }
      node.children?.forEach((child) => items(child, inside));
    };
    items(tree, null);
    tree.children = tree.children?.map((node) =>
      node.type === "element" && node.position
        ? { type: "element", tagName: "div", properties: lines(node.position), children: [node], position: node.position }
        : node,
    );
  };
}

// Where the reading view turns `[[Title]]` into a link: text directly inside one of these (see note-content.tsx).
const LINKED = new Set(["p", "li", "h1", "h2", "h3", "th", "td"]);

/** Must run last. `links` is what the note's links resolved to; a title that is not in it was never looked up. */
export function collectProblems({ links, problems }: { links: Record<string, unknown>; problems: Problem[] }) {
  return (tree: HNode, file: { messages: Report[] }) => {
    for (const message of file.messages) {
      if (message.source !== "rehype-katex") continue;
      // A formula on lines of its own is reported without a place; the block around it has one.
      const line = message.line ?? message.ancestors?.findLast((node) => node.position)?.position?.start.line ?? 1;
      problems.push({ kind: "formula", line, text: "" });
    }
    const walk = (node: HNode, near: number) => {
      const line = node.position?.start.line ?? near;
      for (const child of node.children ?? []) {
        if (child.type !== "text") {
          walk(child, line);
          continue;
        }
        if (!LINKED.has(node.tagName ?? "")) continue;
        const text = child.value ?? "";
        for (const match of text.matchAll(wikiLinkPattern())) {
          if (links[normalizeTitle(match[1])] !== null) continue;
          const before = text.slice(0, match.index).split("\n").length - 1;
          problems.push({ kind: "link", line: (child.position?.start.line ?? line) + before, text: match[1].trim() });
        }
      }
    };
    walk(tree, 1);
    problems.sort((a, b) => a.line - b.line);
  };
}

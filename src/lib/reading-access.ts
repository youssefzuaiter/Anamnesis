// Two rehype plugins that make a note's text usable without seeing or without a mouse (ROADMAP item 90).

type HNode = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: HNode[] };

const LISTS = new Set(["ul", "ol"]);
const textOf = (node: HNode): string => {
  if (node.type === "text") return node.value ?? "";
  return LISTS.has(node.tagName ?? "") ? "" : (node.children ?? []).map(textOf).join("");
};

/** Names every to-do box after the words of its line. Must run before the formulas are drawn: a drawn one holds its text twice. */
export function nameTasks() {
  const walk = (node: HNode, item: HNode | null) => {
    if (node.tagName === "input" && item) {
      node.properties = { ...node.properties, ariaLabel: textOf(item).trim().replace(/\s+/g, " ") || "Task" };
    }
    const inside = node.tagName === "li" ? node : item;
    node.children?.forEach((child) => walk(child, inside));
  };
  return (tree: HNode) => walk(tree, null);
}

/** A formula on its own line scrolls sideways when it is wider than the screen, so the keyboard has to be able to reach it. Runs after they are drawn. */
export function reachFormulas() {
  const walk = (node: HNode) => {
    const classes = node.properties?.className;
    if (Array.isArray(classes) && classes.includes("katex-display")) {
      node.properties = { ...node.properties, tabIndex: 0, role: "group", ariaLabel: "Formula" };
    } else node.children?.forEach(walk);
  };
  return walk;
}

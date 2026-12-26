// Which notes the graph draws. Pure: no React and no database.
import type { GraphEdge, GraphNode } from "@/repositories/link-repository";

/**
 * The most notes drawn. The layout compares every pair 300 times: 0.14 s for 300 notes,
 * 2 s for 1,000, and at 10,000 the page never opened. More than this many titles cannot be read on one board anyway.
 */
export const MAX_GRAPH_NOTES = 300;

export type DatedNode = GraphNode & { updatedAt: Date };

/** All the notes if they fit; otherwise the ones linked with the most others, and among equals the most recently edited. */
export function pickGraph(nodes: DatedNode[], edges: GraphEdge[], max = MAX_GRAPH_NOTES): { nodes: GraphNode[]; edges: GraphEdge[]; left: number } {
  const plain = ({ id, title, tags }: DatedNode): GraphNode => ({ id, title, tags });
  if (nodes.length <= max) return { nodes: nodes.map(plain), edges, left: 0 };

  const neighbours = new Map<string, Set<string>>(nodes.map((node) => [node.id, new Set()]));
  for (const { source, target } of edges) {
    neighbours.get(source)?.add(target);
    neighbours.get(target)?.add(source);
  }
  const linked = (node: DatedNode) => neighbours.get(node.id)!.size;
  const drawn = [...nodes].sort((a, b) => linked(b) - linked(a) || b.updatedAt.getTime() - a.updatedAt.getTime()).slice(0, max);
  const ids = new Set(drawn.map((node) => node.id));
  return {
    nodes: drawn.map(plain),
    edges: edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target)),
    left: nodes.length - max,
  };
}

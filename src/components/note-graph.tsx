"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { GraphNode, GraphEdge } from "@/repositories/link-repository";
import { boardOf, labelText, namesThatFit, WIDTH, type Point } from "@/lib/graph-layout";

/** Height of a name, in screen pixels, however far the board is zoomed out to fit. */
const LETTERS = 11;
/** Up to this many notes every name is written, as there is room; past it, only names that do not cover one another. */
const ALL_NAMED = 40;

function NodeDot({
  node,
  pos,
  size,
  letters,
  named,
  dimmed,
  toSvgPoint,
  onMove,
  onOpen,
}: {
  node: GraphNode;
  pos: Point;
  size: number;
  /** Height of the name in board units. */
  letters: number;
  named: boolean;
  dimmed: boolean;
  toSvgPoint: (e: React.PointerEvent) => Point;
  onMove: (id: string, point: Point) => void;
  onOpen: (id: string) => void;
}) {
  const dragRef = useRef<{ moved: boolean } | null>(null);

  return (
    <g
      transform={`translate(${pos.x}, ${pos.y})`}
      className="cursor-pointer"
      opacity={dimmed ? 0.35 : 1}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = { moved: false };
      }}
      onPointerMove={(e) => {
        if (!dragRef.current) return;
        dragRef.current.moved = true;
        onMove(node.id, toSvgPoint(e));
      }}
      onPointerUp={() => {
        const wasDrag = dragRef.current?.moved ?? false;
        dragRef.current = null;
        if (!wasDrag) onOpen(node.id);
      }}
    >
      <title>{node.title}</title>
      <circle r={size} fill="var(--accent)" fillOpacity={0.88} />
      {named && (
        <text
          x={size + letters * 0.45}
          y={letters * 0.36}
          fontSize={letters}
          fill="var(--text-muted)"
          className="select-none"
        >
          {labelText(node.title)}
        </text>
      )}
    </g>
  );
}

export function NoteGraph({ nodes, edges, layout }: { nodes: GraphNode[]; edges: GraphEdge[]; layout: Map<string, Point> }) {
  const router = useRouter();
  const [positions, setPositions] = useState(layout);
  // Fixed to where the notes started, so that dragging one does not move the board under it.
  const board = useMemo(() => boardOf(layout), [layout]);
  // Screen pixels per board unit. Known once drawn; until then, as if the board were as wide as on a desktop.
  const [scale, setScale] = useState(WIDTH / board.width);
  const [hovered, setHovered] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const degree = useMemo(() => {
    const counts = new Map<string, number>();
    for (const edge of edges) {
      counts.set(edge.source, (counts.get(edge.source) ?? 0) + 1);
      counts.set(edge.target, (counts.get(edge.target) ?? 0) + 1);
    }
    return counts;
  }, [edges]);

  const neighbors = useMemo(() => {
    if (!hovered) return null;
    const set = new Set<string>([hovered]);
    for (const edge of edges) {
      if (edge.source === hovered) set.add(edge.target);
      if (edge.target === hovered) set.add(edge.source);
    }
    return set;
  }, [hovered, edges]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const now = svg.getScreenCTM()?.a;
      if (now) setScale(now);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [board]);

  const letters = LETTERS / scale;
  const named = useMemo(() => {
    if (nodes.length <= ALL_NAMED) return new Set(nodes.map((node) => node.id));
    const links = (node: GraphNode) => degree.get(node.id) ?? 0;
    return namesThatFit([...nodes].sort((a, b) => links(b) - links(a)), positions, letters, board.x + board.width);
  }, [nodes, degree, positions, letters, board]);

  function toSvgPoint(e: React.PointerEvent): Point {
    const toBoard = svgRef.current?.getScreenCTM()?.inverse();
    if (!toBoard) return { x: 0, y: 0 };
    const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(toBoard);
    return { x, y };
  }

  function handleMove(id: string, point: Point) {
    setPositions((prev) => {
      const next = new Map(prev);
      next.set(id, point);
      return next;
    });
  }

  return (
    <div className="flex-1 overflow-hidden rounded-xl border border-border-subtle bg-surface">
      <svg
        ref={svgRef}
        viewBox={`${board.x} ${board.y} ${board.width} ${board.height}`}
        className="h-full w-full touch-none"
        onPointerLeave={() => setHovered(null)}
      >
        <g>
          {edges.map((edge, i) => {
            const a = positions.get(edge.source);
            const b = positions.get(edge.target);
            if (!a || !b) return null;
            const dimmed = neighbors ? !(neighbors.has(edge.source) && neighbors.has(edge.target)) : false;
            return (
              <line
                key={i}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke="var(--border-strong)"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
                opacity={dimmed ? 0.15 : 0.7}
              />
            );
          })}
        </g>
        <g>
          {nodes.map((node) => {
            const pos = positions.get(node.id);
            if (!pos) return null;
            const size = (4 + Math.min(degree.get(node.id) ?? 0, 10) * 1.1) / Math.max(scale, 0.5);
            return (
              <g
                key={node.id}
                onPointerEnter={() => setHovered(node.id)}
              >
                <NodeDot
                  node={node}
                  pos={pos}
                  size={size}
                  letters={letters}
                  named={named.has(node.id) || (neighbors?.has(node.id) ?? false)}
                  dimmed={neighbors ? !neighbors.has(node.id) : false}
                  toSvgPoint={toSvgPoint}
                  onMove={handleMove}
                  onOpen={(id) => router.push(`/notes/${id}`)}
                />
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

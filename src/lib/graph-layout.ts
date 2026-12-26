// The note graph's layout (ROADMAP: /notes/graph). Pure: no React and no DOM, so it can be tested and run identically on the server and in the browser.
import type { GraphNode, GraphEdge } from "@/repositories/link-repository";

export const WIDTH = 900;
export const HEIGHT = 560;
const ITERATIONS = 300;
const REPULSION = 14000;
const SPRING_LENGTH = 110;
const SPRING_STRENGTH = 0.02;
const CENTER_STRENGTH = 0.008;
const DAMPING = 0.85;
/** The furthest a note moves in one step, falling to a small nudge by the last one. Without it, notes that start close push one another tens of
 *  thousands of pixels away, which happened from about 100 notes. */
const FIRST_STEP = 60;
const LAST_STEP = 2;

export type Point = { x: number; y: number };

/**
 * A minimal force-directed layout, run once to a resting position rather than
 * animated every frame. O(n²) repulsion over a couple hundred iterations is
 * 0.14 s for 300 notes, the most that `pickGraph` lets through, so there is no
 * need for a physics library or a continuous simulation loop.
 *
 * Run on the server only, and sent to the browser: with this many steps the two
 * can end apart, and it need not be paid for twice.
 */
export function computeLayout(nodes: GraphNode[], edges: GraphEdge[]): Map<string, Point> {
  const cx = WIDTH / 2;
  const cy = HEIGHT / 2;
  const radius = Math.min(WIDTH, HEIGHT) / 3;

  const state = new Map<string, { x: number; y: number; vx: number; vy: number }>();
  nodes.forEach((node, i) => {
    const angle = (i / Math.max(nodes.length, 1)) * Math.PI * 2;
    state.set(node.id, {
      x: cx + Math.cos(angle) * radius,
      y: cy + Math.sin(angle) * radius,
      vx: 0,
      vy: 0,
    });
  });

  for (let iter = 0; iter < ITERATIONS; iter++) {
    for (let i = 0; i < nodes.length; i++) {
      const a = state.get(nodes[i].id)!;
      for (let j = i + 1; j < nodes.length; j++) {
        const b = state.get(nodes[j].id)!;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const distSq = Math.max(dx * dx + dy * dy, 1);
        const dist = Math.sqrt(distSq);
        const force = REPULSION / distSq;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }
    }

    for (const edge of edges) {
      const a = state.get(edge.source);
      const b = state.get(edge.target);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.max(Math.sqrt(dx * dx + dy * dy), 0.01);
      const force = (dist - SPRING_LENGTH) * SPRING_STRENGTH;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }

    const furthest = FIRST_STEP + ((LAST_STEP - FIRST_STEP) * iter) / ITERATIONS;
    for (const node of nodes) {
      const p = state.get(node.id)!;
      p.vx = (p.vx + (cx - p.x) * CENTER_STRENGTH) * DAMPING;
      p.vy = (p.vy + (cy - p.y) * CENTER_STRENGTH) * DAMPING;
      const speed = Math.hypot(p.vx, p.vy);
      if (speed > furthest) {
        p.vx *= furthest / speed;
        p.vy *= furthest / speed;
      }
      p.x += p.vx;
      p.y += p.vy;
    }
  }

  const positions = new Map<string, Point>();
  // Two decimals: a hundredth of a pixel is invisible, and shorter to send.
  const round = (n: number) => Math.round(n * 100) / 100;
  for (const [id, p] of state) positions.set(id, { x: round(p.x), y: round(p.y) });
  return positions;
}

export type Board = { x: number; y: number; width: number; height: number };

const MARGIN = 40;

/** The part of the plane to show so that every note is on it: the usual board, grown to fit. */
export function boardOf(positions: Map<string, Point>): Board {
  let [left, top, right, bottom] = [0, 0, WIDTH, HEIGHT];
  for (const p of positions.values()) {
    left = Math.min(left, p.x - MARGIN);
    top = Math.min(top, p.y - MARGIN);
    right = Math.max(right, p.x + MARGIN);
    bottom = Math.max(bottom, p.y + MARGIN);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

const LONGEST_LABEL = 32;

export function labelText(title: string): string {
  return title.length > LONGEST_LABEL ? `${title.slice(0, LONGEST_LABEL - 1).trimEnd()}…` : title;
}

/**
 * The notes whose names can be written without covering another name, taken in the order given (most linked first). `size` is the
 * height of the letters in board units; a letter is taken as 0.6 of that wide. A name that would run off the `right` edge is left out.
 */
export function namesThatFit(nodes: GraphNode[], positions: Map<string, Point>, size: number, right = Infinity): Set<string> {
  const taken: { left: number; right: number; top: number; bottom: number }[] = [];
  const fit = new Set<string>();
  for (const node of nodes) {
    const p = positions.get(node.id);
    if (!p) continue;
    const box = { left: p.x - size, right: p.x + size * (1.5 + 0.6 * labelText(node.title).length), top: p.y - size * 0.8, bottom: p.y + size * 0.8 };
    if (box.right > right || taken.some((t) => box.left < t.right && t.left < box.right && box.top < t.bottom && t.top < box.bottom)) continue;
    taken.push(box);
    fit.add(node.id);
  }
  return fit;
}

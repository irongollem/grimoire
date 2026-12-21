/*
 * "Place all" (#1460, design 13 frame 11): where the places still off a map would stand if the DM pressed Accept.
 * Pure and deterministic: the same inputs always give the same ghosts, so a Cancel and a second press shows the
 * same map. Nothing here writes; the Atlas draws the result as ghosts and writes the pins on Accept.
 */
import type { Point } from "@/lib/locations/mapPose";

export interface PlaceAllChild {
  id: string;
  name: string;
  /** The id of the place this one is directly inside, when that may be one of the others being placed. */
  underId?: string | null;
}

export interface PlaceAllInput {
  children: readonly PlaceAllChild[];
  /** Pins already on the map (fractions 0..1); new ones keep clear of them. */
  placed: readonly Point[];
  /** The part of the map ghosts may be spread in, as fractions. Defaults to the map less a margin. */
  bounds?: { x0: number; y0: number; x1: number; y1: number };
  /** A child already known to stand somewhere (a drawn building of the same name), by child id. */
  anchors?: ReadonlyMap<string, Point>;
  /** The least distance between two spread pins, as a fraction of the map's width. */
  gap?: number;
}

export interface Ghost extends Point {
  id: string;
  /** Put on a drawn building rather than spread. */
  matched: boolean;
}

export interface LeftOver {
  id: string;
  name: string;
  reason: string;
}

export interface PlaceAllResult {
  ghosts: Ghost[];
  leftOver: LeftOver[];
}

export const DEFAULT_BOUNDS = { x0: 0.06, y0: 0.06, x1: 0.94, y1: 0.94 };
const DEFAULT_GAP = 0.04;
/** How many spots are tried before a child is said to have no room. */
const TRIES = 600;

/** The n-th point of a Halton sequence in `base`: evenly spread, and the same every time. */
function halton(n: number, base: number): number {
  let f = 1;
  let r = 0;
  for (let i = n; i > 0; i = Math.floor(i / base)) {
    f /= base;
    r += f * (i % base);
  }
  return r;
}

const far = (a: Point, b: Point, gap: number) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 >= gap * gap;

export function placeAll({ children, placed, bounds = DEFAULT_BOUNDS, anchors, gap = DEFAULT_GAP }: PlaceAllInput): PlaceAllResult {
  const names = new Map(children.map((c) => [c.id, c.name]));
  const ghosts: Ghost[] = [];
  const leftOver: LeftOver[] = [];
  const taken: Point[] = [...placed];

  for (const child of children) {
    const at = anchors?.get(child.id);
    if (!at) continue;
    ghosts.push({ id: child.id, x: at.x, y: at.y, matched: true });
    taken.push(at);
  }

  let next = 1;
  for (const child of children) {
    if (anchors?.has(child.id)) continue;
    const above = child.underId ? names.get(child.underId) : undefined;
    if (above !== undefined) {
      leftOver.push({ id: child.id, name: child.name, reason: `under ${above}` });
      continue;
    }
    let spot: Point | null = null;
    while (next <= TRIES && !spot) {
      const at = {
        x: bounds.x0 + halton(next, 2) * (bounds.x1 - bounds.x0),
        y: bounds.y0 + halton(next, 3) * (bounds.y1 - bounds.y0),
      };
      next++;
      if (taken.every((t) => far(at, t, gap))) spot = at;
    }
    if (!spot) {
      leftOver.push({ id: child.id, name: child.name, reason: "no room left" });
      continue;
    }
    taken.push(spot);
    ghosts.push({ id: child.id, x: spot.x, y: spot.y, matched: false });
  }
  return { ghosts, leftOver };
}

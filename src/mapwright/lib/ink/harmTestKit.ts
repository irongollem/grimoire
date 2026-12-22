/*
 * Towns for the tests of fire and flood (#1456): bare houses on a lattice of 16 m, with only the water, walls and
 * ground a test asks for.
 */
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { testTown } from "@/mapwright/lib/ink/testTown";
import type { Building, Grid, TownModel } from "@/mapwright/public/town";
import type { Point, Scar } from "@/mapwright/public/types";

export const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

export function ground(height: (x: number, y: number) => number = () => 4): Grid {
  const [x0, y0, step, cols, rows] = [-640, -640, 16, 81, 81];
  const values = Array.from({ length: cols * rows }, (_, i) => height(x0 + (i % cols) * step, y0 + Math.floor(i / cols) * step));
  return { x0, y0, step, cols, rows, values };
}

export const house = (x: number, y: number, born = 0): Building => ({
  id: `h${x}_${y}`,
  born,
  lot: `l${x}_${y}`,
  use: "house",
  zone: "core",
  shade: 0.5,
  parts: [{ born, role: "house", ring: rect(x - 4, y - 3, x + 4, y + 3), ridge: [[x - 4, y], [x + 4, y]] }],
});

/** Houses every `gap` metres over a box. */
export function block(x0: number, y0: number, x1: number, y1: number, gap = 20): Building[] {
  const out: Building[] = [];
  for (let y = y0; y <= y1; y += gap) for (let x = x0; x <= x1; x += gap) out.push(house(x, y));
  return out;
}

export const lake = (ring: Point[]): TownModel["water"][number] => ({ id: "w", kind: "lake", source: "seed", course: null, banks: [], area: [[...ring, ring[0]]] });

export function townWithHouses(buildings: Building[], more: { water?: TownModel["water"]; height?: Grid; walls?: TownModel["walls"] } = {}): TownModel {
  return {
    ...testTown(),
    buildings,
    roads: [],
    squares: [],
    landmarks: [],
    water: more.water ?? [],
    walls: more.walls ?? [],
    ground: { ...testTown().ground, height: more.height ?? ground() },
  };
}

export const middle = (b: Building): Point => ringCentroid(b.parts[0].ring);

export const scar = (kind: Scar["kind"], path: Point[], radius: number): Scar => ({ id: `${kind}${path[0][0]}_${path[0][1]}`, kind, paths: [path], radius });

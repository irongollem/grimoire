/*
 * A cut square (`siteCut.types.ts`) turned into an ordinary, editable Drawing (#1456 story 17): ground regions,
 * walls and doors, bounds, props, labels and
 * street names. All clipping to the square happens here.
 */
import { fitLabel, type MeasureLabel } from "@/cartographer/lib/annotationFit";
import { cutDoorIntoWall } from "@/cartographer/lib/doorCut";
import { CORNER_TURN_DEG, fitLoop, fitRun } from "@/cartographer/lib/brushWalls";
import { layoutLineLabel } from "@/cartographer/lib/lineLabel";
import { areaLoops } from "@/cartographer/lib/groundRaster";
import { jaccard } from "@/cartographer/lib/publish";
import { putGroundRegions } from "@/cartographer/lib/groundRegions";
import type { LibraryDressing } from "@/cartographer/lib/dressing.types";
import { dist, lerp, projectOnSegment, samePt } from "@/cartographer/lib/wallEdit/geometry";
import { canonicalCells } from "@/lib/map/cellSignature";
import { cellsInsideRing } from "@/lib/map/polygon";
import {
  cellKey,
  emptyLayers,
  type BoundKind,
  type DungeonMapLayers,
  type EdgeSegType,
  type GroundRegion,
  type PackRef,
  type WallEdge,
} from "@/types/dungeonMap.types";
import { deriveSpaces } from "./structure";
import { CUT_SURFACE_ORDER, type CutBuilding, type CutLine, type CutPoint, type CutRoomShape, type SiteCut } from "./siteCut.types";
import { BOUND_ROLE, type CutMaterials } from "./siteCutMaterials";

export type CutProp = Pick<LibraryDressing, "id" | "footprint_w" | "footprint_h">;

/** How far (cells) a fitted outline may stray from the traced one: under half the narrowest gap the raster can leave
 *  between two loops, so fitting never makes them cross. */
const FIT = 0.06;
/** A door is one square wide. */
const DOOR_WIDTH = 1;
/** Walls shorter than this take a door only when a house has no longer one. */
const DOOR_WALL_MIN = 0.6;
/** The square a label is measured against: the size the published picture is normally lettered at. */
const LABEL_SQUARE = 128;
/** A street name's letter height, in cells. */
const NAME_SIZE = 0.4;
const EPS = 1e-6;

type CutWallType = Extract<CutLine, { material: string }>["type"];
const LINE_TYPE: Record<CutWallType, EdgeSegType> = { wall: "wall", door: "doorClosed", arch: "doorOpen" };

/** Whether the stretch a-b runs along one side of the square. */
function onBorder(a: CutPoint, b: CutPoint, size: number): boolean {
  return [0, 1].some((axis) => [0, size].some((side) => Math.abs(a[axis] - side) < EPS && Math.abs(b[axis] - side) < EPS));
}

const inSquare = ([x, y]: CutPoint, size: number): boolean => x >= 0 && y >= 0 && x <= size && y <= size;

/** The stretch of a-b inside the square, or null (Liang-Barsky). */
function clipSegment(a: CutPoint, b: CutPoint, size: number): [CutPoint, CutPoint] | null {
  let from = 0;
  let to = 1;
  for (const axis of [0, 1]) {
    const d = b[axis] - a[axis];
    for (const [p, q] of [[-d, a[axis]], [d, size - a[axis]]]) {
      if (p === 0) {
        if (q < 0) return null;
        continue;
      }
      if (p < 0) from = Math.max(from, q / p);
      else to = Math.min(to, q / p);
    }
  }
  return from < to ? [lerp(a, b, from), lerp(a, b, to)] : null;
}

/** The stretches of a line inside the square, each as long as it runs unbroken. */
function insideRuns(path: readonly CutPoint[], size: number): CutPoint[][] {
  const runs: CutPoint[][] = [];
  for (let i = 0; i + 1 < path.length; i++) {
    const inside = clipSegment(path[i], path[i + 1], size);
    if (!inside) continue;
    const run = runs[runs.length - 1];
    if (run && samePt(run[run.length - 1], inside[0])) run.push(inside[1]);
    else runs.push([...inside]);
  }
  return runs;
}

const runLength = (run: readonly CutPoint[]): number => run.slice(1).reduce((sum, p, i) => sum + dist(run[i], p), 0);

/** Whether a line turns by no more than a corner's angle where `a`-`b` hands on to `b`-`c`. */
function gentle(a: CutPoint, b: CutPoint, c: CutPoint): boolean {
  const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]];
  return ux * vx + uy * vy >= Math.cos((CORNER_TURN_DEG * Math.PI) / 180) * dist(a, b) * dist(b, c);
}

/** A bound's segments, thinned to the points that hold its shape. A hedge and a crest curve; a fence has corners. */
function addBound(
  layers: DungeonMapLayers,
  type: BoundKind,
  points: readonly CutPoint[],
  size: number,
  material: PackRef,
  newKey: () => string,
): void {
  const thinned = fitRun(points, FIT);
  const laid: WallEdge[] = [];
  for (let i = 0; i + 1 < thinned.length; i++) {
    const inside = clipSegment(thinned[i], thinned[i + 1], size);
    if (!inside || onBorder(inside[0], inside[1], size) || dist(inside[0], inside[1]) < 0.05) continue;
    const wall: WallEdge = { type, ...material, a: inside[0], b: inside[1] };
    laid.push(wall);
    layers.walls[newKey()] = wall;
  }
  if (type !== "hedge" && type !== "cliff") return;
  // Including the last to the first, for a line that closes on itself.
  laid.forEach((wall, i) => {
    const next = laid[(i + 1) % laid.length];
    if (next === wall || !samePt(wall.b, next.a) || !gentle(wall.a, wall.b, next.b)) return;
    wall.smoothB = true;
    next.smoothA = true;
  });
}

function boundaryOf(loops: readonly (readonly CutPoint[])[], material: PackRef, newKey: () => string): Record<string, WallEdge> {
  const boundary: Record<string, WallEdge> = {};
  for (const loop of loops) {
    loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length];
      boundary[newKey()] = { type: "wall", ...material, a: [a[0], a[1]], b: [b[0], b[1]] };
    });
  }
  return boundary;
}

/** Passes of 1-2-1 averaging that take the raster's teeth out of a traced outline. */
const SMOOTHING = 3;

/**
 * A traced loop without the raster's stair steps: each point is averaged with its neighbours. A point on the square's
 * edge only slides along it.
 */
function smoothed(loop: readonly CutPoint[], size: number): CutPoint[] {
  let out = [...loop];
  const held = (v: number): boolean => v <= EPS || v >= size - EPS;
  for (let pass = 0; pass < SMOOTHING; pass++) {
    out = out.map((p, i) => {
      const a = out[(i + out.length - 1) % out.length];
      const b = out[(i + 1) % out.length];
      const mean = (axis: 0 | 1): number => (held(p[axis]) ? p[axis] : (a[axis] + 2 * p[axis] + b[axis]) / 4);
      return [mean(0), mean(1)];
    });
  }
  return out;
}

/** The outlines of an area cut to the square, as few points as hold its shape. */
function fittedLoops(size: number, rings: readonly CutPoint[][], strokes: SiteCut["surfaces"][number]["strokes"] = []): CutPoint[][] {
  return areaLoops(size, rings, strokes).map((loop) => fitLoop(smoothed(loop, size), FIT)).filter((loop) => loop.length >= 3);
}

/**
 * A house's outline. One part that lies wholly inside the square is taken as it is, so the town's wobble is exact;
 * parts to be joined, or a house the frame cuts, go through the raster.
 */
function buildingLoops(building: CutBuilding, size: number): CutPoint[][] {
  const [only] = building.rings;
  if (building.rings.length === 1 && only.every((p) => inSquare(p, size))) {
    const ring = only.filter((p, i) => dist(p, only[(i + 1) % only.length]) > 0.01);
    return ring.length < 3 ? [] : [ring];
  }
  return fittedLoops(size, building.rings);
}

function region(
  name: string,
  material: PackRef,
  z: number,
  boundary: GroundRegion["boundary"],
  over: Partial<Pick<GroundRegion, "category" | "walls">> = {},
): GroundRegion {
  return {
    name,
    material,
    category: "floor",
    z,
    boundary,
    variants: {},
    walls: { mode: "none", material, ids: [], segments: {}, excluded: [] },
    ...over,
  };
}

/** Cuts the house's one door into whichever of its own walls is nearest the street side. */
function cutDoor(layers: DungeonMapLayers, id: string, door: CutPoint, newKey: () => string): void {
  const house = layers.ground[id];
  const own = house.walls.ids.map((key) => ({ key, wall: layers.walls[key] }));
  const wide = own.filter(({ wall }) => dist(wall.a, wall.b) >= DOOR_WALL_MIN);
  const [nearest] = (wide.length > 0 ? wide : own)
    .map(({ key, wall }) => ({ key, wall, ...projectOnSegment(door, wall.a, wall.b) }))
    .sort((a, b) => a.dist - b.dist);
  if (!nearest) return;
  const { wall } = nearest;
  const length = dist(wall.a, wall.b);
  const width = Math.min(DOOR_WIDTH, length);
  const start = Math.max(0, Math.min(length - width, nearest.t * length - width / 2));
  const cut = cutDoorIntoWall(layers.walls, nearest.key, lerp(wall.a, wall.b, start / length), lerp(wall.a, wall.b, (start + width) / length), newKey);
  if (!cut) return;
  const pieces = Object.keys(cut.walls).filter((key) => !layers.walls[key]);
  const ids = [...house.walls.ids.filter((key) => cut.walls[key]), ...pieces];
  layers.walls = cut.walls;
  layers.ground[id] = { ...house, walls: { ...house.walls, ids, segments: Object.fromEntries(ids.map((key) => [key, cut.walls[key]])) } };
}

/** A tree's prop by how broad it is and where it stands. `pick` varies the middle sizes of a wood. */
function treeProp({ radius, kind }: SiteCut["trees"][number], pick: number): string {
  if (kind === "orchard") return radius >= 0.8 ? "dressing_forest_oak" : "dressing_forest_sapling";
  if (radius >= 1.4) return "dressing_forest_great_oak";
  if (radius >= 0.8) return kind === "wood" && pick % 2 === 1 ? "dressing_forest_pine" : "dressing_forest_oak";
  return radius >= 0.45 || kind === "lone" ? "dressing_forest_birch" : "dressing_forest_sapling";
}

/** A number that stays with a spot, so the same cut always lays its trees the same way. */
const spot = ([x, y]: CutPoint): number => Math.abs(Math.round(x * 37 + y * 91));

function placeProps(layers: DungeonMapLayers, cut: SiteCut, props: readonly CutProp[], newKey: () => string): void {
  const byId = new Map(props.map((prop) => [prop.id, prop]));
  const wanted = [
    ...cut.trees.map((tree) => ({ id: treeProp(tree, spot(tree.at)), at: tree.at, rotation: spot(tree.at) % 360 })),
    ...cut.props.map(({ at }) => ({ id: "dressing_well", at, rotation: 0 })),
  ];
  let z = 0;
  for (const { id, at, rotation } of wanted) {
    const prop = byId.get(id);
    if (!prop || !inSquare(at, cut.size)) continue;
    const anchor = (centre: number, span: number): number => Math.max(0, Math.min(cut.size - span, Math.round(centre - span / 2)));
    layers.dressing[newKey()] = { prop_id: id, x: anchor(at[0], prop.footprint_w), y: anchor(at[1], prop.footprint_h), rotation, z: z++ };
  }
}

export function siteCutLayers(
  cut: SiteCut,
  materials: CutMaterials,
  props: readonly CutProp[],
  measure: MeasureLabel,
  newKey: () => string,
): DungeonMapLayers {
  const { size } = cut;
  const square: CutPoint[] = [[0, 0], [size, 0], [size, size], [0, size]];
  const entries: [string, GroundRegion][] = [[newKey(), region("Ground", materials.ground, 0, boundaryOf([square], materials.ground, newKey))]];

  const surfaces = [...cut.surfaces].sort((a, b) => CUT_SURFACE_ORDER.indexOf(a.kind) - CUT_SURFACE_ORDER.indexOf(b.kind));
  for (const surface of surfaces) {
    const loops = fittedLoops(size, surface.rings, surface.strokes);
    if (loops.length === 0) continue;
    const material = materials[surface.kind];
    const category = surface.kind === "water" ? "terrainWater" : "floor";
    entries.push([newKey(), region(surface.name, material, entries.length, boundaryOf(loops, material, newKey), { category })]);
  }

  const doors: [string, CutPoint][] = [];
  for (const building of cut.buildings) {
    if (building.ruined) continue;
    const floor = materials[`${building.material}Floor`];
    const boundary = boundaryOf(buildingLoops(building, size), floor, newKey);
    const edges = Object.values(boundary);
    if (edges.length === 0) continue;
    const id = newKey();
    const walls: GroundRegion["walls"] = {
      mode: "visible",
      material: materials[`${building.material}Wall`],
      ids: [],
      segments: {},
      // The frame cuts the house open: no wall along the square's edge.
      excluded: edges.filter((edge) => onBorder(edge.a, edge.b, size)),
    };
    entries.push([id, region(building.name, floor, entries.length, boundary, { walls })]);
    if (building.door && inSquare(building.door, size)) doors.push([id, building.door]);
  }

  const layers = putGroundRegions(emptyLayers(), entries, newKey);
  for (const [id, door] of doors) cutDoor(layers, id, door, newKey);

  for (const line of cut.lines) {
    if (line.material === undefined) {
      addBound(layers, line.type, line.points, size, materials[BOUND_ROLE[line.type]], newKey);
      continue;
    }
    for (let i = 0; i + 1 < line.points.length; i++) {
      const inside = clipSegment(line.points[i], line.points[i + 1], size);
      if (!inside || onBorder(inside[0], inside[1], size) || dist(inside[0], inside[1]) < 0.05) continue;
      layers.walls[newKey()] = { type: LINE_TYPE[line.type], ...materials[`${line.material}Wall`], a: inside[0], b: inside[1] };
    }
  }

  placeProps(layers, cut, props, newKey);

  for (const { text, path } of cut.names) {
    const [longest] = insideRuns(path, size).sort((a, b) => runLength(b) - runLength(a));
    if (!longest) continue;
    const run = fitRun(longest, FIT);
    const inPixels = run.map(([x, y]): CutPoint => [x * LABEL_SQUARE, y * LABEL_SQUARE]);
    // Lettered legibly and inside the square or left out, as a landmark's name is. Hidden until the DM shows it.
    const picture = { x0: 0, y0: 0, x1: size * LABEL_SQUARE, y1: size * LABEL_SQUARE };
    if (layoutLineLabel(measure, text, inPixels, NAME_SIZE * LABEL_SQUARE, picture) === null) continue;
    layers.labels[newKey()] = { text, path: run, size: NAME_SIZE, players: false };
  }

  for (const { text, at } of cut.labels) {
    const [x, y] = [Math.floor(at[0]), Math.floor(at[1])];
    if (x < 0 || y < 0 || x >= size || y >= size || fitLabel(measure, text, LABEL_SQUARE) === null) continue;
    layers.annotation[cellKey(x, y)] ??= { text };
  }
  layers.roomsOnAsk = true;
  return layers;
}

/** How alike a found room and a house must be, and how much of the room may lie outside the house. */
const ROOM_MATCH = 0.5;
const ROOM_SPILL = 0.1;

/**
 * The ground of each picked building as the drawing has it: the found room that is the house, or, where there is
 * none, the house's own squares. A house open to the ground around it is no room of its own, and the ground must
 * never stand in for it, however much of the square the house fills: hence the limit on what lies outside.
 */
export function cutRoomShapes(cut: SiteCut, layers: DungeonMapLayers, buildingIds: readonly string[]): Map<string, CutRoomShape> {
  const spaces = deriveSpaces(layers);
  const shapes = new Map<string, CutRoomShape>();
  for (const building of cut.buildings) {
    if (!buildingIds.includes(building.id)) continue;
    const loops = buildingLoops(building, cut.size);
    const own = canonicalCells(loops.flatMap((loop) => cellsInsideRing(loop)));
    const inside = new Set(own);
    const [best] = spaces
      .filter((space) => space.cells.filter((cell) => !inside.has(cell)).length <= space.cells.length * ROOM_SPILL)
      .map((space) => ({ space, score: jaccard(space.cells, own) }))
      .filter(({ score }) => score >= ROOM_MATCH)
      .sort((a, b) => b.score - a.score);
    shapes.set(
      building.id,
      best
        ? { cells: best.space.cells, vertices: best.space.outline, signature: best.space.signature }
        : // Unsigned: the drawing never found this room, so a publish must not take it for one the drawing has lost.
          { cells: own, vertices: loops.length === 1 ? loops[0] : null, signature: null },
    );
  }
  return shapes;
}

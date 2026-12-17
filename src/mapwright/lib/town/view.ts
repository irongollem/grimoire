/*
 * A moment of a fully grown town. The model holds the whole history; these cut it at a time `t` on the born
 * clock without touching it, so one generated model serves every position of the population slider.
 */
import { SOULS_PER_DWELLING, bandOf, clamp, lerp, smoothstep, soulsAtBorn } from "@/mapwright/lib/town/params";
import type { Road, RoadClass, TownBand, TownModel } from "@/mapwright/public/town";
import { ROAD_CLASSES } from "@/mapwright/public/town";
import type { Dated, Point, View } from "@/mapwright/public/types";

/** Metres: the narrowest sheet, and how the sheet widens with the town. */
const MIN_WIDTH = 420;
const WIDTH_PER_EXTENT = 2.4;
const MARGIN = 160;
/** How far the sheet leans from the centre to the crossing. */
const CROSSING_LEAN = 0.35;

const DEFAULT_ORDER: Record<TownBand, number> = { hamlet: 0.2, village: 0.3, town: 0.4, city: 0.55 };

export function defaultOrderFor(souls: number): number {
  return DEFAULT_ORDER[bandOf(souls)];
}

export function populationAt(model: TownModel, t: number): number {
  let low = 0;
  let high = model.dwellingBorn.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (model.dwellingBorn[mid] <= t) low = mid + 1;
    else high = mid;
  }
  return Math.round((low * SOULS_PER_DWELLING) / 10) * 10;
}

/** The entry in force at `t`, as a list of one, or an empty list before the first. */
function latest<T extends Dated>(entries: readonly T[], t: number): T[] {
  return entries.filter((entry) => entry.born <= t).slice(-1);
}

/** The stretches of the road that exist at `t`. The first keeps the road's id, so what refers to it still does. */
function roadPiecesAt(road: Road, t: number): Road[] {
  const spans: [from: number, to: number][] = [];
  let from = 0;
  for (let i = 0; i <= road.points.length; i++) {
    if (i < road.points.length && road.since[0][i] <= t) continue;
    if (i - from >= 2) spans.push([from, i]);
    from = i + 1;
  }
  return spans.map(([start, end], n) => {
    const [trail, lane, street, avenue] = road.since;
    return {
      ...road,
      id: n === 0 ? road.id : `${road.id}:${n}`,
      points: road.points.slice(start, end),
      since: [trail.slice(start, end), lane.slice(start, end), street.slice(start, end), avenue.slice(start, end)],
    };
  });
}

export function townAt(model: TownModel, t: number): TownModel {
  const born = (entry: Dated) => entry.born <= t;
  const standing = (entry: Dated & { gone: number }) => entry.born <= t && t < entry.gone;
  const { trees } = model.outskirts;
  const grown: number[] = [];
  for (let i = 0; i < trees.length; i += 6) {
    if (standing({ born: trees[i + 3], gone: trees[i + 4] })) grown.push(...trees.slice(i, i + 6));
  }
  const wards = model.wards.filter(born);
  const live = new Set(wards.map((ward) => ward.id));
  // A house can be older than the ward it will belong to; until then it belongs to none.
  const inLiveWard = <T extends { ward: string | null }>(entry: T): T => ({
    ...entry,
    ward: entry.ward !== null && live.has(entry.ward) ? entry.ward : null,
  });
  return {
    ...model,
    dwellingBorn: model.dwellingBorn.filter((when) => when <= t),
    roads: model.roads.flatMap((road) => roadPiecesAt(road, t)),
    bridges: model.bridges
      .map((bridge) => ({ ...bridge, stages: latest(bridge.stages, t) }))
      .filter((bridge) => bridge.stages.length > 0),
    blocks: model.blocks.filter(standing).map(inLiveWard),
    lots: model.lots
      .filter(born)
      .map(inLiveWard)
      .map((lot) => ({ ...lot, garden: lot.garden && born(lot.garden) ? lot.garden : null })),
    buildings: model.buildings.filter(born).map((building) => ({ ...building, parts: building.parts.filter(born) })),
    landmarks: model.landmarks
      .map((landmark) => ({ ...landmark, stages: latest(landmark.stages, t) }))
      .filter((landmark) => landmark.stages.length > 0),
    squares: model.squares
      .map((square) => ({ ...square, stages: latest(square.stages, t) }))
      .filter((square) => square.stages.length > 0),
    walls: model.walls.filter(born),
    wards,
    outskirts: {
      ...model.outskirts,
      fields: model.outskirts.fields.filter(standing),
      hedges: model.outskirts.hedges.filter(standing),
      trees: grown,
    },
    labels: model.labels
      .map((label) => ({ ...label, texts: latest(label.texts, t) }))
      .filter((label) => label.texts.length > 0),
  };
}

/** The road at `t` cut into stretches of one class each, neighbours sharing their joint. */
export function roadRunsAt(road: Road, t: number): { points: Point[]; roadClass: RoadClass }[] {
  const runs: { points: Point[]; roadClass: RoadClass }[] = [];
  let open: { points: Point[]; roadClass: RoadClass } | null = null;
  for (let i = 0; i + 1 < road.points.length; i++) {
    let top = -1;
    for (let c = 0; c < ROAD_CLASSES.length; c++) {
      if (road.since[c][i] <= t && road.since[c][i + 1] <= t) top = c;
    }
    if (top < 0) {
      open = null;
    } else if (open && open.roadClass === ROAD_CLASSES[top]) {
      open.points.push(road.points[i + 1]);
    } else {
      open = { points: [road.points[i], road.points[i + 1]], roadClass: ROAD_CLASSES[top] };
      runs.push(open);
    }
  }
  return runs;
}

/** Souls over which a town's frame goes from the wide one to the tight one: the first stretch of the town band. */
const TIGHT_FROM = 1000;
const TIGHT_TO = 2000;
/** The tight frame leaves this share of the built area's span as countryside on each side. */
const BUILT_MARGIN = 0.06;

/** The built area at `t`: the lots that are not farms and the outermost wall standing, as a box. */
function builtBox(model: TownModel, t: number): { x0: number; y0: number; x1: number; y1: number } | null {
  const farms = new Set(model.buildings.filter((b) => b.use === "farm").map((b) => b.lot));
  const standing = model.walls.filter((w) => w.born <= t);
  const outer = standing.reduce((most, w) => Math.max(most, w.ring), -1);
  const points: Point[] = [
    ...model.lots.filter((lot) => lot.born <= t && !farms.has(lot.id)).flatMap((lot) => lot.frontage),
    ...standing.filter((w) => w.ring === outer).flatMap((w) => w.runs.flat()),
  ];
  if (points.length === 0) return null;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/**
 * The sheet framing the town at `t`, inside the model's bounds. `aspect` is width over height. A hamlet or
 * village is framed on the whole reach of its houses with a wide margin; from 1,000 souls to 2,000 the frame
 * closes in, by degrees so the sheet never jumps at the band edge, until it is filled by the built and walled
 * area with a modest margin and the outskirts run off the sheet.
 */
export function sheetFor(model: TownModel, t: number, aspect: number): View {
  const [x, y] = model.centre;
  let extent = 0;
  // A farm far down a road is in the country: framing it would show every hamlet from a city's height.
  const farms = new Set(model.buildings.filter((b) => b.use === "farm").map((b) => b.lot));
  for (const lot of model.lots) {
    if (lot.born > t || farms.has(lot.id)) continue;
    for (const [px, py] of lot.frontage) {
      extent = Math.max(extent, Math.sqrt((px - x) * (px - x) + (py - y) * (py - y)));
    }
  }
  const { x0, y0, x1, y1 } = model.bounds;
  const ground = Math.min(x1 - x0, (y1 - y0) * aspect);
  let width = Math.min(Math.max(MIN_WIDTH, WIDTH_PER_EXTENT * extent + MARGIN), ground);
  let cx = model.crossing ? lerp(x, model.crossing[0], CROSSING_LEAN) : x;
  let cy = model.crossing ? lerp(y, model.crossing[1], CROSSING_LEAN) : y;
  const built = builtBox(model, t);
  const tight = smoothstep(TIGHT_FROM, TIGHT_TO, soulsAtBorn(t));
  if (built && tight > 0) {
    const span = Math.max(built.x1 - built.x0, (built.y1 - built.y0) * aspect);
    const close = Math.min(Math.max(MIN_WIDTH, span * (1 + 2 * BUILT_MARGIN)), ground);
    width = lerp(width, close, tight);
    cx = lerp(cx, (built.x0 + built.x1) / 2, tight);
    cy = lerp(cy, (built.y0 + built.y1) / 2, tight);
  }
  const height = width / aspect;
  return {
    cx: clamp(cx, x0 + width / 2, x1 - width / 2),
    cy: clamp(cy, y0 + height / 2, y1 - height / 2),
    width,
  };
}

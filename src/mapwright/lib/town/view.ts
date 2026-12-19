/*
 * A moment of a fully grown town. The model holds the whole history; these cut it at a time `t` on the born
 * clock without touching it, so one generated model serves every position of the population slider.
 */
import {
  SOULS_PER_DWELLING,
  bandOf,
  bornForPopulation,
  clamp,
  lerp,
  smoothstep,
  soulsAtBorn,
  WALL_RINGS,
} from "@/mapwright/lib/town/params";
import { servedOf } from "@/mapwright/lib/town/served";
import { SLIDER_STEPS, soulsAtSlider } from "@/mapwright/lib/town/populationScale";
import type { Lot, Road, RoadClass, TownBand, TownModel } from "@/mapwright/public/town";
import { ROAD_CLASSES } from "@/mapwright/public/town";
import { subdivide } from "@/mapwright/lib/polyline";
import type { Dated, Pin, Point, Stroke, View } from "@/mapwright/public/types";

/** Metres: the narrowest sheet, and how the sheet widens with the town. */
const MIN_WIDTH = 420;
const WIDTH_PER_EXTENT = 2.4;
const MARGIN = 160;
/** How far the sheet leans from the centre to the crossing. */
const CROSSING_LEAN = 0.35;

const OUTER_RING = WALL_RINGS.length - 1;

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

/** The stretches of the road drawn at `t`. The first keeps the road's id, so what refers to it still does. */
function roadPiecesAt(road: Road, from: Float64Array, t: number): Road[] {
  const spans: [start: number, end: number][] = [];
  let start = 0;
  for (let i = 0; i <= from.length; i++) {
    if (i < from.length && from[i] <= t) continue;
    if (i > start) spans.push([start, i + 1]);
    start = i + 1;
  }
  return spans.map(([first, end], n) => {
    const [trail, lane, street, avenue] = road.since;
    return {
      ...road,
      id: n === 0 ? road.id : `${road.id}:${n}`,
      points: road.points.slice(first, end),
      since: [trail.slice(first, end), lane.slice(first, end), street.slice(first, end), avenue.slice(first, end)],
      ...(road.drawn ? { drawn: road.drawn.slice(first, end - 1) } : {}),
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
  const served = servedOf(model);
  const shown = (date: number | undefined) => date === undefined || date <= t;
  const inLiveWard = <T extends { ward: string | null }>(entry: T): T => ({
    ...entry,
    ward: entry.ward !== null && live.has(entry.ward) ? entry.ward : null,
  });
  return {
    ...model,
    dwellingBorn: model.dwellingBorn.filter((when) => when <= t),
    roads: model.roads.flatMap((road) => roadPiecesAt(road, served.roads.get(road) as Float64Array, t)),
    bridges: model.bridges
      .map((bridge) => ({ ...bridge, stages: latest(bridge.stages, t) }))
      .filter((bridge) => bridge.stages.length > 0),
    blocks: model.blocks.filter((block) => standing(block) && shown(served.blocks.get(block.id))).map(inLiveWard),
    lots: model.lots
      .filter(born)
      .map(inLiveWard)
      .map((lot) => ({ ...lot, garden: lot.garden && born(lot.garden) ? lot.garden : null })),
    buildings: model.buildings.filter(born).map((building) => ({ ...building, parts: building.parts.filter(born) })),
    landmarks: model.landmarks
      .map((landmark) => ({ ...landmark, stages: latest(landmark.stages, t) }))
      .filter((landmark) => landmark.stages.length > 0),
    squares: model.squares
      .filter((square) => shown(served.greens.get(square.id)))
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
      .filter((label) => {
        if (label.kind === "street") return shown(served.streetNames.get(label.ref));
        if (label.kind === "district") return shown(served.quarterNames.get(label.id));
        return label.kind !== "square" || shown(served.greens.get(label.ref));
      })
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
/**
 * The most one step of the slider widens the sheet. A step adds up to 5% souls, so up to about 2.5% of width
 * passes straight through, and a new wall ring a quarter wider than the town is spread over six steps.
 */
export const MAX_WIDEN_PER_STEP = 1.04;

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** What one slider step needs framed; it does not depend on the sheet's shape. */
interface Step {
  t: number;
  reach: number;
  built: Box | null;
  /** The landmarks standing at the step, as one box. */
  marks: Box | null;
  /** The painted strokes near the built ground, as one box; null for none. */
  paint: Box | null;
}

/** A house this far past the outer ring's farthest point is in a suburb of its own. */
const SUBURB_BEYOND = 80;

/**
 * The lots the frame looks at. A farm far down a road, or a suburb well beyond the outer wall, is out in the
 * country: framing it would show the city as a patch in a wide field. Measured from the centre rather than
 * against the ring's line, so the far bank, which no wall goes round, still counts.
 */
function framedLots(model: TownModel): Lot[] {
  const farms = new Set(model.buildings.filter((b) => b.use === "farm").map((b) => b.lot));
  const [x, y] = model.centre;
  const away = ([px, py]: Point) => Math.sqrt((px - x) * (px - x) + (py - y) * (py - y));
  const outer = model.walls.filter((w) => w.ring === OUTER_RING).flatMap((w) => w.runs.flat());
  const most = outer.length > 0 ? outer.reduce((far, p) => Math.max(far, away(p)), 0) + SUBURB_BEYOND : Infinity;
  return model.lots.filter((lot) => !farms.has(lot.id) && away(lot.frontage[0]) <= most);
}

function boxOf(points: readonly Point[], into: Box | null): Box | null {
  let box = into;
  for (const [x, y] of points) {
    box = box
      ? { x0: Math.min(box.x0, x), y0: Math.min(box.y0, y), x1: Math.max(box.x1, x), y1: Math.max(box.y1, y) }
      : { x0: x, y0: y, x1: x, y1: y };
  }
  return box;
}

/** A landmark is drawn a little outside its footprint (a wheel, a roof's overhang, its label). */
const LANDMARK_MARGIN = 20;

/** Every landmark standing by `t`, with its radius and a margin, as one box. */
function marksBox(model: TownModel, t: number): Box | null {
  let box: Box | null = null;
  for (const mark of model.landmarks) {
    const stages = mark.stages.filter((stage) => stage.born <= t);
    if (stages.length === 0) continue;
    const reach = mark.radius + LANDMARK_MARGIN;
    const points: Point[] = [
      [mark.at[0] - reach, mark.at[1] - reach],
      [mark.at[0] + reach, mark.at[1] + reach],
      ...stages.flatMap((stage) => [...stage.parts.flatMap((part) => part.ring), ...(stage.enclosure?.ring ?? [])]),
    ];
    box = boxOf(points, box);
  }
  return box;
}

/**
 * Metres: paint is framed where it lies within this far of the built ground (the lots and the outer wall standing),
 * so the DM's lake or forest beside the village stays on the sheet, while a stroke drawn out in the far country does
 * not drag the whole sheet out to it. Each stroke is judged a piece at a time: a long river or cliff keeps the part
 * near the town on the sheet and the rest off it.
 */
export const PAINT_REACH = 260;
/** Metres: how much of a brush's own radius is framed round a painted point (a forest of 300 m does not need 300 m of margin). */
const PAINT_MARGIN_CAP = 60;
/** Metres between the points a stroke's paths are sampled at. */
const PAINT_STEP = 25;

/** Each stroke's samples, with the margin each is framed with. */
function paintSamples(strokes: readonly Stroke[]): { at: Point; margin: number }[] {
  const out: { at: Point; margin: number }[] = [];
  for (const stroke of strokes) {
    const margin = Math.min(Math.max(stroke.radius, 0), PAINT_MARGIN_CAP);
    for (const path of stroke.paths) {
      if (path.length === 0) continue;
      for (const at of path.length === 1 ? path : subdivide(path, PAINT_STEP)) out.push({ at, margin });
    }
  }
  return out;
}

/** Metres of a pin's own glyph and label, framed round it. */
const PIN_MARGIN = 40;

/** What else the DM put on the sheet, besides strokes: pins, and the rings of the locks. */
export interface Placed {
  pins?: readonly Pin[];
  /** The rings of the recipe's locks. */
  rings?: readonly (readonly Point[])[];
}

/** A pin is framed with its margin, a lock ring along its whole line. */
function placedSamples({ pins = [], rings = [] }: Placed): { at: Point; margin: number }[] {
  const out: { at: Point; margin: number }[] = pins.map((pin) => ({ at: [pin.x, pin.y], margin: PIN_MARGIN }));
  for (const ring of rings) {
    if (ring.length === 0) continue;
    for (const at of subdivide([...ring, ring[0]] as Point[], PAINT_STEP)) out.push({ at, margin: 0 });
  }
  return out;
}

/** The painted samples within PAINT_REACH of the built ground at a step, with their margins, as one box. */
function paintBox(samples: readonly { at: Point; margin: number }[], built: Box | null, centre: Point): Box | null {
  const near = built ?? { x0: centre[0], y0: centre[1], x1: centre[0], y1: centre[1] };
  let box: Box | null = null;
  for (const { at, margin } of samples) {
    const [x, y] = at;
    if (x < near.x0 - PAINT_REACH || x > near.x1 + PAINT_REACH || y < near.y0 - PAINT_REACH || y > near.y1 + PAINT_REACH) continue;
    box = boxOf([[x - margin, y - margin], [x + margin, y + margin]], box);
  }
  return box;
}

let sliderTimes: number[] | null = null;

/** The moments the population slider can stop at. */
function timesOfSlider(): number[] {
  if (!sliderTimes) {
    const souls = new Set<number>();
    for (let position = 0; position <= SLIDER_STEPS; position++) souls.add(soulsAtSlider(position));
    sliderTimes = [...souls].map(bornForPopulation);
  }
  return sliderTimes;
}

const stepsCache = new WeakMap<TownModel, { steps: Step[]; town: Box | null }>();

/**
 * The reach of the framed lots and the box of them and the outermost wall standing, at every slider step, and the
 * box of the lots at the first size that is framed tight.
 */
function stepsOf(model: TownModel): { steps: Step[]; town: Box | null } {
  const cached = stepsCache.get(model);
  if (cached) return cached;
  const [x, y] = model.centre;
  const lots = framedLots(model).sort((a, b) => a.born - b.born);
  const walls = model.walls.map((wall) => ({ born: wall.born, ring: wall.ring, points: wall.runs.flat() }));
  let next = 0;
  let reach = 0;
  let lotBox: Box | null = null;
  let town: Box | null = null;
  const steps = timesOfSlider().map((t) => {
    for (; next < lots.length && lots[next].born <= t; next++) {
      for (const [px, py] of lots[next].frontage) {
        reach = Math.max(reach, Math.sqrt((px - x) * (px - x) + (py - y) * (py - y)));
      }
      lotBox = boxOf(lots[next].frontage, lotBox);
    }
    const standing = walls.filter((w) => w.born <= t);
    const outer = standing.reduce((most, w) => Math.max(most, w.ring), -1);
    const built = standing.filter((w) => w.ring === outer).reduce((box, w) => boxOf(w.points, box), lotBox);
    if (!town && soulsAtBorn(t) >= TIGHT_TO) town = lotBox;
    const marks = marksBox(model, t);
    return { t, reach, built, marks, paint: null };
  });
  // A model that never becomes a town has nothing to hold its frame to.
  const grows = model.dwellingBorn.length * SOULS_PER_DWELLING >= TIGHT_TO;
  const found = { steps, town: grows ? town : null };
  stepsCache.set(model, found);
  return found;
}

/**
 * The frame one moment asks for on its own. A hamlet or village is framed on the whole reach of its houses with a
 * wide margin; from 1,000 souls to 2,000 it closes in until it is filled by the built and walled area. The sheet
 * never narrows, so a village's is never wider than the town it grows into needs: one house far down the lane
 * would otherwise hold the frame wide until the town had grown out to it.
 */
function wanted(model: TownModel, step: Step, town: Box | null, aspect: number, ground: number): View {
  const [x, y] = model.centre;
  let width = Math.min(Math.max(MIN_WIDTH, WIDTH_PER_EXTENT * step.reach + MARGIN), ground);
  let cx = model.crossing ? lerp(x, model.crossing[0], CROSSING_LEAN) : x;
  let cy = model.crossing ? lerp(y, model.crossing[1], CROSSING_LEAN) : y;
  if (town && soulsAtBorn(step.t) < TIGHT_TO) {
    const most = Math.max(MIN_WIDTH, tightWidth(town, aspect));
    if (width > most) {
      width = most;
      const height = width / aspect;
      cx = clamp(cx, town.x1 - width / 2, town.x0 + width / 2);
      cy = clamp(cy, town.y1 - height / 2, town.y0 + height / 2);
    }
  }
  const { built } = step;
  const tight = smoothstep(TIGHT_FROM, TIGHT_TO, soulsAtBorn(step.t));
  if (built && tight > 0) {
    const close = Math.min(Math.max(MIN_WIDTH, tightWidth(built, aspect)), ground);
    width = lerp(width, close, tight);
    cx = lerp(cx, (built.x0 + built.x1) / 2, tight);
    cy = lerp(cy, (built.y0 + built.y1) / 2, tight);
  }
  return within(model, { cx, cy, width }, aspect);
}

/** The width of a sheet filled by the box, with its margin of countryside. */
function tightWidth(box: Box, aspect: number): number {
  return Math.max(box.x1 - box.x0, (box.y1 - box.y0) * aspect) * (1 + 2 * BUILT_MARGIN);
}

/** The view moved onto the ground the town was made on. */
function within(model: TownModel, view: View, aspect: number): View {
  const { x0, y0, x1, y1 } = model.bounds;
  const { width } = view;
  const height = width / aspect;
  return {
    cx: clamp(view.cx, x0 + width / 2, x1 - width / 2),
    cy: clamp(view.cy, y0 + height / 2, y1 - height / 2),
    width,
  };
}

/** The narrowest frame near `next` that still shows all of `held` and, once the town is framed tight, all that is built. */
function grownToHold(model: TownModel, held: View, next: View, step: Step, aspect: number, ground: number): View {
  const edges = (view: View): Box => {
    const half = view.width / 2;
    return { x0: view.cx - half, y0: view.cy - half / aspect, x1: view.cx + half, y1: view.cy + half / aspect };
  };
  const a = edges(held);
  const corners: Point[] = [
    [a.x0, a.y0],
    [a.x1, a.y1],
  ];
  if (step.built && soulsAtBorn(step.t) > TIGHT_FROM) {
    corners.push([step.built.x0, step.built.y0], [step.built.x1, step.built.y1]);
  }
  if (step.marks) corners.push([step.marks.x0, step.marks.y0], [step.marks.x1, step.marks.y1]);
  if (step.paint) corners.push([step.paint.x0, step.paint.y0], [step.paint.x1, step.paint.y1]);
  const b = edges(next);
  const all = boxOf(corners, b) as Box;
  const width = Math.min(Math.max(next.width, all.x1 - all.x0, (all.y1 - all.y0) * aspect), ground);
  const height = width / aspect;
  // As wide as the ground allows, not all of it may fit. Even then no edge moves inwards.
  const room = (width - held.width) / 2;
  const cx = clamp(clamp(next.cx, all.x1 - width / 2, all.x0 + width / 2), held.cx - room, held.cx + room);
  const cy = clamp(clamp(next.cy, all.y1 - height / 2, all.y0 + height / 2), held.cy - room / aspect, held.cy + room / aspect);
  return within(model, { cx, cy, width }, aspect);
}

/**
 * The sheet framing the town at `t`, inside the model's bounds. `aspect` is width over height. Each step of the
 * slider's frame holds the one before it, so the sheet only widens and never slides away. It widens by at most
 * MAX_WIDEN_PER_STEP a step: the whole history is in the model, so a jump to come (a new wall ring) is eased in
 * over the growth before it. The DM's strokes, pins and lock rings are framed where they lie near the built ground.
 */
export function sheetFor(
  model: TownModel,
  t: number,
  aspect: number,
  strokes: readonly Stroke[] = [],
  placed: Placed = {},
): View {
  const { x0, y0, x1, y1 } = model.bounds;
  const ground = Math.min(x1 - x0, (y1 - y0) * aspect);
  const found0 = stepsOf(model);
  const { town } = found0;
  const samples = [...(strokes.length > 0 ? paintSamples(strokes) : []), ...placedSamples(placed)];
  const steps =
    samples.length > 0
      ? found0.steps.map((step) => ({ ...step, paint: paintBox(samples, step.built, model.centre) }))
      : found0.steps;
  const frames: View[] = [];
  for (const step of steps) {
    const own = wanted(model, step, town, aspect, ground);
    const held = frames.length > 0 ? frames[frames.length - 1] : own;
    frames.push(grownToHold(model, held, own, step, aspect, ground));
  }
  // A moment between two steps takes the later one, which shows everything born by then.
  const found = steps.findIndex((step) => step.t >= t);
  const at = found < 0 ? steps.length - 1 : found;
  let eased = frames[frames.length - 1];
  for (let i = frames.length - 2; i >= at; i--) {
    const own = frames[i];
    const width = Math.max(own.width, eased.width / MAX_WIDEN_PER_STEP);
    // Part way from its own frame to the next one's, so it holds the first and lies inside the second.
    const share = eased.width > own.width ? (width - own.width) / (eased.width - own.width) : 0;
    eased = { cx: lerp(own.cx, eased.cx, share), cy: lerp(own.cy, eased.cy, share), width };
  }
  return eased;
}

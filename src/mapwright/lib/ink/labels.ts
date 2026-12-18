/*
 * The lettering on the sheet (#1456). `labelCandidates` says what may be written and where it may go,
 * `placeLabels` takes them by priority and gives each the free spot that crosses the least, and `labelOps` turns
 * the result into ops. The town's own name belongs to the cartouche; pins are drawn by the furniture and reach
 * the placer only as boxes to keep clear of.
 */
import { boxGrid, grown, overlaps, turnedBox } from "@/mapwright/lib/ink/collide";
import type { BoxGrid } from "@/mapwright/lib/ink/collide";
import { capHeight } from "@/mapwright/lib/ink/fonts";
import type { FontSet } from "@/mapwright/lib/ink/fonts";
import { cityness } from "@/mapwright/lib/ink/hands";
import type { HandSpec } from "@/mapwright/lib/ink/hands";
import { PIGMENTS, WATER_INK } from "@/mapwright/lib/ink/palette";
import {
  clipPath,
  clipSegment,
  layGlyphs,
  letter,
  offsetPath,
  pathOf,
  readable,
  slicePath,
} from "@/mapwright/lib/ink/textPath";
import type { LaidGlyph, Lettering, Path } from "@/mapwright/lib/ink/textPath";
import type { Box, FontSpec, OpSink, PlacedLabel, Rgb, Sheet, TextMeasurer } from "@/mapwright/lib/ink/types";
import { rand01, stage } from "@/mapwright/lib/hash";
import type { StageKey } from "@/mapwright/lib/hash";
import { chaikin } from "@/mapwright/lib/polyline";
import { quantise } from "@/mapwright/lib/town/params";
import { roadRunsAt } from "@/mapwright/lib/town/view";
import { direction } from "@/mapwright/lib/trig";
import { ROAD_CLASSES, ROAD_WIDTHS } from "@/mapwright/public/town";
import type { Label, Road, TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const ST_ROTATE = stage("ink.label.rotate");
const ST_BASELINE = stage("ink.label.baseline");
const ST_SCALE = stage("ink.label.scale");

/** Units nothing is lettered within, and the share of the sheet a street or river name keeps from its edge. */
export const SHEET_INSET_UNITS = 22;
const LINE_INSET = 0.06;
export const HALO_WIDTH = 4.4;
const HALO_ALPHA = 0.9;
/** The paper laid softly behind a name that sits on roofs: a wide faint pass, then a closer one. */
const SOFT_HALO = [
  { width: 12, alpha: 0.28 },
  { width: 6.5, alpha: 0.62 },
] as const;
/** At a city's height the bed grows: each pass is this much wider and denser, and a third, closest pass joins. */
const CITY_HALO = { widen: 0.9, denser: 0.3, core: { width: 3.4, alpha: 0.8 } } as const;
/** The narrow bed under a street name at city scale; a ward's is several times wider. */
const STREET_BED = { width: 6, alpha: 0.5 } as const;
/** Units kept between two halos; street names, which run side by side, keep more. */
const CLEARANCE = 2;
const STREET_CLEARANCE = 6;
/** Units two names of features keep apart, so a market's landmarks do not read as one paragraph. */
const FEATURE_CLEARANCE = 9;
/** What wins when names compete: a place over the district around it, both over any street. */
const RANK: Record<Label["kind"], number> = { town: 0, water: 1, landmark: 2, district: 3, square: 4, street: 5 };
/** A name fills at most this much of its window. */
const FILL = 0.92;
/** Below this many units a metre a lane or track is named only where it runs well past its name. */
const FAR_K = 0.6;
const FAR_LANE_FACTOR = 1.6;
/*
 * Where along a stretch a street's name is tried, nearest the middle first: a curved name takes the least bent of
 * them, a straight one the first that stays on its chord.
 */
const STREET_WINDOWS = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.1, 0.9];
/** A name's room beside the road reads as centred in the road when the road is this much wider than its capitals. */
const ROAD_CENTRE_RATIO = 1.15;
/** The share of a street stretch a long avenue's name is tracked out to fill, and the most it opens each gap, in ems. */
const STREET_SHARE = 0.7;
const STREET_SPREAD_MAX = 0.3;
/** How far the road under a lane's or track's straight name may stray from the name's chord, in ems. */
const LANE_SAG = 0.35;
/** Bends are told apart by this many steps of (1 - cosine of the sharpest turn between two letters). */
const BEND_STEPS = 400;
const WATER_WINDOWS = [0.6, 0.4, 0.75, 0.25];
/** Stretches of one way that are tried, longest first. */
const STRETCHES = 3;
/** Units. */
const FILL_FLOORS = [0, 2.2, 3, 4.2];
const DISTRICT_ALPHA = 0.85;
/** The most a district's capitals are pushed apart to fill its span, in ems on top of the font's own. */
const SPREAD_MAX = 0.18;
/** Metres. */
const WALL_HALF = 2.2;
/** What crossing each costs: no number of roads or landmarks outweighs a wall. */
const COST = { wall: 1000, landmark: 10, road: 1 } as const;

/**
 * How many streets a sheet names, by how far it is seen from: a village all of them, a town its streets and
 * lanes with room between, a city only a handful of its avenues and main streets. `gap` is in units between names.
 */
export function streetRules(k: number): { minClass: number; most: number; gap: number } {
  if (k < 0.8) return { minClass: 2, most: 11, gap: 190 };
  if (k < 1.8) return { minClass: 1, most: 18, gap: 120 };
  return { minClass: 0, most: Infinity, gap: 0 };
}

/**
 * How many ward names a sheet carries and how far apart they stand, in units: a town all of them; a city only
 * the wards that matter, spread out so no stretch of roofs holds two lettered names side by side.
 */
export function wardRules(k: number): { most: number; gap: number } {
  const city = cityness(k);
  if (city < 0.3) return { most: Infinity, gap: 0 };
  return { most: 7, gap: 230 * city };
}

interface LinePath {
  path: Path;
  /** Units from the line's middle to its edge. */
  halfWidth: number;
  /** The line is wide enough for its name to sit in it. */
  centred: boolean;
}

export interface Candidate {
  id: string;
  kind: Label["kind"];
  priority: number;
  text: string;
  font: FontSpec;
  colour: "ink" | "water" | "rubric";
  alpha: number;
  /** Metres. Keys the hand's letter jitter. */
  anchor: Point;
  /** The model id of what is named. */
  ref: string;
  place:
    | { form: "along"; lines: LinePath[]; way: string | null; minFactor: number; curved: boolean }
    | { form: "around"; x: number; y: number; radius: number; centreFirst: boolean }
    | { form: "spaced"; x: number; y: number; cos: number; sin: number; length: number };
}

type Soft =
  | { kind: "wall" | "road"; a: Point; b: Point; half: number; owner: string | null }
  | { kind: "landmark"; box: Box; owner: string };

export type Avoid = BoxGrid<Soft>;

/*
 * Where a district's capitals are centred, which way they run (cos, sin) and how long a line they may spread
 * along, in units. A district with no span is level through its point and spreads over nothing.
 */
function districtAxis(at: Point, span: Label["span"], sheet: Sheet) {
  if (!span) return { x: sheet.x(at[0]), y: sheet.y(at[1]), cos: 1, sin: 0, length: 0 };
  const [[ax, ay], [bx, by]] = span;
  const [dx, dy] = [bx - ax, by - ay];
  const length = Math.sqrt(dx * dx + dy * dy);
  const [cos, sin] = length > 0 ? [dx / length, dy / length] : [1, 0];
  return { x: sheet.x((ax + bx) / 2), y: sheet.y((ay + by) / 2), cos, sin, length: sheet.len(length) };
}

/** How far out from a point label's spot its name starts, in metres; null if what it names is not there. */
function clearance(label: Label, town: TownModel, t: number): number | null {
  if (label.kind === "landmark") return town.landmarks.find((l) => l.id === label.ref)?.radius ?? null;
  const square = town.squares.find((s) => s.id === label.ref);
  const [stageNow] = square?.stages.filter((s) => s.born <= t).slice(-1) ?? [];
  if (!stageNow) return null;
  const xs = stageNow.ring.map((p) => p[0]);
  const ys = stageNow.ring.map((p) => p[1]);
  return Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2;
}

const project = (sheet: Sheet, points: readonly Point[]): Point[] =>
  points.map(([x, y]): Point => [sheet.x(x), sheet.y(y)]);

function lineBox(sheet: Sheet): Box {
  const dx = sheet.width * LINE_INSET;
  const dy = sheet.height * LINE_INSET;
  return { x0: dx, y0: dy, x1: sheet.width - dx, y1: sheet.height - dy };
}

const samePoint = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];

/** The standing pieces of one way, joined end to end, each with the widest class in it. */
function stretchesOf(roads: readonly Road[], t: number): { points: Point[]; top: number }[] {
  const chains: { points: Point[]; top: number }[] = [];
  for (const road of roads) {
    for (const run of roadRunsAt(road, t)) {
      const top = ROAD_CLASSES.indexOf(run.roadClass);
      const [first, last] = [run.points[0], run.points[run.points.length - 1]];
      const chain = chains.find((c) => samePoint(c.points[c.points.length - 1], first) || samePoint(c.points[0], last));
      if (!chain) {
        chains.push({ points: [...run.points], top });
        continue;
      }
      if (samePoint(chain.points[chain.points.length - 1], run.points[0])) chain.points.push(...run.points.slice(1));
      else chain.points.unshift(...run.points.slice(0, -1));
      chain.top = Math.max(chain.top, top);
    }
  }
  return chains;
}

function visibleLines(sheet: Sheet, points: readonly Point[], halfWidth: number, centred: boolean): LinePath[] {
  const parts = clipPath(chaikin(project(sheet, points), 2), lineBox(sheet));
  return parts.map((part) => ({ path: pathOf(part), halfWidth, centred }));
}

export function labelCandidates(town: TownModel, t: number, sheet: Sheet, fonts: FontSet): Candidate[] {
  const ways = new Map<string, Road[]>();
  for (const road of town.roads) {
    const group = ways.get(road.way);
    if (group) group.push(road);
    else ways.set(road.way, [road]);
  }

  const out: Candidate[] = [];
  for (const label of town.labels) {
    const [entry] = label.texts.filter((e) => e.born <= t).slice(-1);
    if (!entry || label.kind === "town") continue;
    const { id, kind, priority, ref } = label;
    const base = { id, kind, priority, ref, text: entry.text, alpha: 1 };

    if (label.kind === "street") {
      const stretches = stretchesOf(ways.get(ref) ?? [], t);
      if (stretches.length === 0) continue;
      const top = Math.max(...stretches.map((s) => s.top));
      if (top < streetRules(sheet.k).minClass) continue;
      const font = fonts.street[ROAD_CLASSES[top]];
      const lines = stretches
        .flatMap((s) => {
          const fill = Math.max(FILL_FLOORS[s.top], sheet.len(ROAD_WIDTHS[s.top]));
          return visibleLines(sheet, s.points, fill / 2 + sheet.weight(1), fill >= ROAD_CENTRE_RATIO * capHeight(font));
        })
        .sort((a, b) => b.path.length - a.path.length)
        .slice(0, STRETCHES);
      if (lines.length === 0) continue;
      const minFactor = sheet.k < FAR_K && top <= 1 ? FAR_LANE_FACTOR : 0;
      out.push({
        ...base,
        font,
        colour: "ink",
        anchor: stretches[0].points[0],
        // Streets and avenues are lettered along their curve; lanes and tracks stay straight.
        place: { form: "along", lines, way: ref, minFactor, curved: top >= 2 },
      });
    } else if (label.kind === "water") {
      const { along } = label;
      if (!along) continue;
      const widths = town.water.find((w) => w.id === ref)?.course?.halfWidth;
      if (!widths) continue;
      const half = sheet.len(widths.reduce((sum, w) => sum + w, 0) / widths.length);
      const centred = 2 * half >= 1.3 * capHeight(fonts.water);
      const lines = visibleLines(sheet, along, half, centred)
        .sort((a, b) => b.path.length - a.path.length)
        .slice(0, STRETCHES);
      if (lines.length === 0) continue;
      out.push({
        ...base,
        font: fonts.water,
        colour: "water",
        anchor: along[0],
        place: { form: "along", lines, way: null, minFactor: 0, curved: true },
      });
    } else if (label.at) {
      if (!sheet.visible(label.at[0], label.at[1], 0)) continue;
      if (label.kind === "district") {
        out.push({
          ...base,
          alpha: DISTRICT_ALPHA,
          font: fonts.district,
          colour: "ink",
          anchor: label.at,
          place: { form: "spaced", ...districtAxis(label.at, label.span, sheet) },
        });
      } else {
        const radius = clearance(label, town, t);
        if (radius === null) continue;
        const square = label.kind === "square";
        out.push({
          ...base,
          font: square ? fonts.square : fonts.landmark,
          colour: square ? "ink" : "rubric",
          anchor: label.at,
          place: {
            form: "around",
            x: sheet.x(label.at[0]),
            y: sheet.y(label.at[1]),
            radius: sheet.len(radius),
            centreFirst: square,
          },
        });
      }
    }
  }
  return out;
}

/** What a label would rather not cross: walls, streets and avenues, and landmarks. */
export function labelAvoid(town: TownModel, t: number, sheet: Sheet): Avoid {
  const grid = boxGrid<Soft>();
  const line = (kind: "wall" | "road", points: readonly Point[], half: number, owner: string | null) => {
    const projected = project(sheet, points);
    for (let i = 1; i < projected.length; i++) {
      const [a, b] = [projected[i - 1], projected[i]];
      const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
      const box = { x0, x1, y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) };
      grid.add(grown(box, half), { kind, a, b, half, owner });
    }
  };
  for (const wall of town.walls) {
    for (const run of wall.runs) line("wall", run, sheet.len(WALL_HALF) + sheet.weight(3) / 2, null);
  }
  for (const road of town.roads) {
    for (const run of roadRunsAt(road, t)) {
      const top = ROAD_CLASSES.indexOf(run.roadClass);
      if (top >= 2) line("road", run.points, Math.max(FILL_FLOORS[top], sheet.len(ROAD_WIDTHS[top])) / 2, road.way);
    }
  }
  for (const landmark of town.landmarks) {
    const [current] = landmark.stages.filter((s) => s.born <= t).slice(-1);
    const corners = current ? current.parts.flatMap((part) => project(sheet, part.ring)) : [];
    if (corners.length === 0) continue;
    const box = {
      x0: Math.min(...corners.map((p) => p[0])),
      y0: Math.min(...corners.map((p) => p[1])),
      x1: Math.max(...corners.map((p) => p[0])),
      y1: Math.max(...corners.map((p) => p[1])),
    };
    grid.add(box, { kind: "landmark", box, owner: landmark.id });
  }
  return grid;
}

function straight(
  x: number,
  y: number,
  lettering: Lettering,
  font: FontSpec,
  { cos, sin, tracking } = { cos: 1, sin: 0, tracking: font.tracking },
): LaidGlyph[] | null {
  // A unit to spare at each end: a tilted path's length can round to less than the name laid on it.
  const half = lettering.width / 2 + 1;
  const [dx, dy] = [cos * half, sin * half];
  return layGlyphs(
    pathOf(
      readable([
        [x - dx, y - dy],
        [x + dx, y + dy],
      ]),
    ),
    lettering,
    font.size,
    tracking,
  );
}

/** The letters pushed apart to fill `length`, and the tracking that now lies between them. */
function spread(lettering: Lettering, font: FontSpec, length: number, most = SPREAD_MAX) {
  const gaps = lettering.chars.length - 1;
  const room = gaps > 0 ? (length * FILL - lettering.width) / gaps : 0;
  const extra = Math.max(0, Math.min(room, most * font.size));
  const advances = lettering.advances.map((advance) => advance + extra);
  return {
    lettering: { ...lettering, advances, width: lettering.width + extra * gaps },
    tracking: font.tracking + extra,
  };
}

function onLine(
  line: LinePath,
  at: number,
  side: number,
  lettering: Lettering,
  font: FontSpec,
  tracking = font.tracking,
): LaidGlyph[] | null {
  const window = lettering.width / FILL;
  if (window > line.path.length) return null;
  const start = Math.max(0, Math.min(line.path.length - window, at * line.path.length - window / 2));
  const middle = readable(slicePath(line.path, start, start + window));
  const beside = side * (line.halfWidth + 0.62 * font.size);
  return layGlyphs(pathOf(side === 0 ? middle : offsetPath(middle, beside)), lettering, font.size, tracking);
}

/**
 * A lane's or track's name, laid straight along the chord of its window, or null where the way under it strays
 * from that chord by more than the name can bear: a straight name over a curving lane would leave the lane.
 */
function onChord(line: LinePath, at: number, side: number, lettering: Lettering, font: FontSpec): LaidGlyph[] | null {
  const window = lettering.width / FILL;
  if (window > line.path.length) return null;
  const start = Math.max(0, Math.min(line.path.length - window, at * line.path.length - window / 2));
  const piece = readable(slicePath(line.path, start, start + window));
  const [a, b] = [piece[0], piece[piece.length - 1]];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = Math.sqrt(dx * dx + dy * dy);
  if (length === 0) return null;
  const [cos, sin] = [dx / length, dy / length];
  const sag = Math.max(...piece.map(([x, y]) => Math.abs((x - a[0]) * sin - (y - a[1]) * cos)));
  if (sag > LANE_SAG * font.size) return null;
  const beside = side * (line.halfWidth + 0.62 * font.size);
  const x = (a[0] + b[0]) / 2 + sin * beside;
  const y = (a[1] + b[1]) / 2 - cos * beside;
  return straight(x, y, lettering, font, { cos, sin, tracking: font.tracking });
}

/** How sharply the sharpest neighbouring pair of letters turns, in steps. */
function bend(glyphs: readonly LaidGlyph[]): number {
  let worst = 0;
  for (let i = 1; i < glyphs.length; i++) {
    const turn = 1 - (glyphs[i - 1].cos * glyphs[i].cos + glyphs[i - 1].sin * glyphs[i].sin);
    if (turn > worst) worst = turn;
  }
  return Math.round(worst * BEND_STEPS);
}

/** A street's name along its curve: spread over the stretch, then plain; in each, the least bent window first. */
function* curvedSpots(place: Extract<Candidate["place"], { form: "along" }>, lettering: Lettering, font: FontSpec) {
  for (const line of place.lines) {
    if (line.path.length < place.minFactor * lettering.width) continue;
    const sides = line.centred ? [0] : [1, -1];
    const wide = spread(lettering, font, (line.path.length * STREET_SHARE) / FILL, STREET_SPREAD_MAX);
    const close = { lettering, tracking: font.tracking };
    for (const set of wide.tracking > close.tracking ? [wide, close] : [close]) {
      const laid: { glyphs: LaidGlyph[]; bend: number }[] = [];
      for (const at of STREET_WINDOWS) {
        for (const side of sides) {
          const glyphs = onLine(line, at, side, set.lettering, font, set.tracking);
          if (glyphs) laid.push({ glyphs, bend: bend(glyphs) });
        }
      }
      laid.sort((a, b) => a.bend - b.bend);
      for (const { glyphs } of laid) yield glyphs;
    }
  }
}

/** Every spot a candidate may take, in the order it would like them. */
function* spots(candidate: Candidate, lettering: Lettering): Generator<LaidGlyph[] | null> {
  const { place, font } = candidate;
  if (place.form === "along") {
    if (candidate.kind === "street" && place.curved) {
      yield* curvedSpots(place, lettering, font);
      return;
    }
    for (const line of place.lines) {
      if (line.path.length < place.minFactor * lettering.width) continue;
      const sides = line.centred ? [0] : [1, -1];
      if (candidate.kind === "water") {
        for (const at of WATER_WINDOWS) for (const side of sides) yield onLine(line, at, side, lettering, font);
      } else {
        for (const at of STREET_WINDOWS) for (const side of sides) yield onChord(line, at, side, lettering, font);
      }
    }
  } else if (place.form === "around") {
    const { x, y, radius, centreFirst } = place;
    const across = radius + 4 + lettering.width / 2;
    const down = radius + 4 + font.size / 2;
    const offsets: readonly [number, number][] = [
      ...(centreFirst ? [[0, 0] as [number, number]] : []),
      [0, down],
      [0, -down],
      [across, 0],
      [-across, 0],
      [across, down],
      [-across, down],
      [across, -down],
      [-across, -down],
    ];
    for (const [dx, dy] of offsets) yield straight(x + dx, y + dy, lettering, font);
  } else {
    const line = font.size * 1.4;
    const wide = spread(lettering, font, place.length);
    const close = { lettering, tracking: font.tracking };
    for (const set of wide.tracking > close.tracking ? [wide, close] : [close]) {
      for (const dx of [0, -0.75, 0.75]) {
        for (const rows of [0, 1, -1, 2, -2, 3, -3]) {
          const [along, down] = [dx * lettering.width, rows * line];
          const x = place.x + place.cos * along - place.sin * down;
          const y = place.y + place.sin * along + place.cos * down;
          yield straight(x, y, set.lettering, font, { cos: place.cos, sin: place.sin, tracking: set.tracking });
        }
      }
    }
  }
}

/** The hand's unsteady letters, the same for one label whatever the view. */
function jittered(glyphs: LaidGlyph[], candidate: Candidate, sheet: Sheet, hand: HandSpec) {
  const [qx, qy] = [quantise(candidate.anchor[0]), quantise(candidate.anchor[1])];
  const { rotate, baseline, scale } = hand.glyphJitter;
  return glyphs.map((glyph, i) => {
    const swing = (st: StageKey) => 2 * rand01(sheet.seed, st, qx, qy, i) - 1;
    const [c, s] = direction(rotate * swing(ST_ROTATE));
    const drop = baseline * swing(ST_BASELINE);
    return {
      ch: glyph.ch,
      half: glyph.half,
      x: glyph.x - glyph.sin * drop,
      y: glyph.y + glyph.cos * drop,
      cos: glyph.cos * c - glyph.sin * s,
      sin: glyph.sin * c + glyph.cos * s,
      scale: 1 + scale * swing(ST_SCALE),
    };
  });
}

function crossing(avoid: Avoid, candidate: Candidate, boxes: readonly Box[]): number {
  const way = candidate.place.form === "along" ? candidate.place.way : null;
  const crossed = new Set<Soft>();
  for (const box of boxes) {
    for (const soft of avoid.hits(box)) {
      if (soft.kind === "landmark") {
        if (soft.owner !== candidate.ref) crossed.add(soft);
        continue;
      }
      // A street runs beside its own way, and capitals spaced across a district run over its streets.
      if (soft.kind === "road" && (candidate.kind === "district" || soft.owner === way)) continue;
      if (clipSegment(soft.a, soft.b, grown(box, soft.half))) crossed.add(soft);
    }
  }
  let cost = 0;
  for (const soft of crossed) cost += COST[soft.kind];
  return cost;
}

/** The colours of the names a mood tints: water and landmark names. */
export interface Tones {
  water: Rgb;
  rubric: Rgb;
}

/**
 * By priority, then id. A label takes its first spot that touches no other label, no `obstacles` box and not the
 * sheet's margin and crosses the least; with no such spot it is dropped and named.
 */
export function placeLabels(
  candidates: readonly Candidate[],
  obstacles: readonly Box[],
  sheet: Sheet,
  measure: TextMeasurer,
  hand: HandSpec,
  avoid: Avoid,
  tones: Tones = { water: WATER_INK, rubric: PIGMENTS.rubric },
): { placed: PlacedLabel[]; dropped: string[] } {
  const taken = boxGrid<{ box: Box; street: boolean; feature: boolean }>();
  for (const box of obstacles) taken.add(box, { box, street: false, feature: false });
  const inside = grown({ x0: 0, y0: 0, x1: sheet.width, y1: sheet.height }, -SHEET_INSET_UNITS);

  const free = (box: Box, street: boolean) => {
    if (box.x0 < inside.x0 || box.y0 < inside.y0 || box.x1 > inside.x1 || box.y1 > inside.y1) return false;
    return taken.hits(grown(box, FEATURE_CLEARANCE)).every((other) => {
      const keep = street && other.street ? STREET_CLEARANCE : !street && other.feature ? FEATURE_CLEARANCE : CLEARANCE;
      return !overlaps(grown(box, keep), other.box);
    });
  };
  const rules = streetRules(sheet.k);
  const streets: { x: number; y: number; text: string }[] = [];
  const wards = wardRules(sheet.k);
  const named: { x: number; y: number; text: string }[] = [];
  const crowded = (x: number, y: number) =>
    streets.some((s) => (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y) < rules.gap * rules.gap);

  const placed: PlacedLabel[] = [];
  const dropped: string[] = [];
  const order = [...candidates].sort(
    (a, b) => RANK[a.kind] - RANK[b.kind] || b.priority - a.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  for (const candidate of order) {
    const lettering = letter(candidate.text, candidate.font, measure);
    const street = candidate.kind === "street";
    // Past the sheet's share of street names, or saying one already written somewhere.
    if (street && (streets.length >= rules.most || (rules.gap > 0 && streets.some((s) => s.text === candidate.text)))) {
      dropped.push(candidate.id);
      continue;
    }
    const ward = candidate.kind === "district";
    // A ward is named once, and in a city only the few that matter, well apart.
    if (ward && (named.length >= wards.most || named.some((w) => w.text === candidate.text))) {
      dropped.push(candidate.id);
      continue;
    }
    const apart = (x: number, y: number) =>
      !ward || named.every((w) => (w.x - x) * (w.x - x) + (w.y - y) * (w.y - y) >= wards.gap * wards.gap);
    let best: { glyphs: ReturnType<typeof jittered>; boxes: Box[]; cost: number } | null = null;
    for (const spot of spots(candidate, lettering)) {
      if (!spot) continue;
      const glyphs = jittered(spot, candidate, sheet, hand);
      const boxes = glyphs.map((g) =>
        grown(turnedBox(g.x, g.y, g.cos, g.sin, g.half * g.scale, (candidate.font.size / 2) * g.scale), HALO_WIDTH / 2),
      );
      const middle = glyphs[Math.floor(glyphs.length / 2)];
      if (!boxes.every((box) => free(box, street)) || (street && crowded(middle.x, middle.y)) || !apart(middle.x, middle.y)) continue;
      const cost = crossing(avoid, candidate, boxes);
      if (!best || cost < best.cost) best = { glyphs, boxes, cost };
      if (cost === 0) break;
    }
    if (!best) {
      dropped.push(candidate.id);
      continue;
    }
    for (const box of best.boxes) taken.add(box, { box, street, feature: !street });
    const middle = best.glyphs[Math.floor(best.glyphs.length / 2)];
    if (street) streets.push({ x: middle.x, y: middle.y, text: candidate.text });
    if (ward) named.push({ x: middle.x, y: middle.y, text: candidate.text });
    placed.push({
      id: candidate.id,
      kind: candidate.kind,
      text: lettering.text,
      font: candidate.font,
      rgb: candidate.colour === "water" ? tones.water : candidate.colour === "rubric" ? tones.rubric : hand.ink,
      alpha: candidate.alpha * hand.inkAlpha,
      glyphs: best.glyphs
        .filter((g) => g.ch !== " ")
        .map(({ ch, x, y, cos, sin, scale }) => ({ ch, x, y, cos, sin, scale })),
      boxes: best.boxes,
    });
  }
  return { placed, dropped };
}

/**
 * The halo lifts the linework on the "ink" layer, so call this after everything else drawn there; the paint
 * carries on behind the letters, which go on "letters". District and landmark names also get a soft bed of
 * paper there, since lifting the ink alone leaves roof colour under them.
 */
export function labelOps(placed: readonly PlacedLabel[], sink: OpSink, paper: Rgb, city = 0): void {
  const beds = [
    ...SOFT_HALO.map(({ width, alpha }) => ({
      width: width * (1 + CITY_HALO.widen * city),
      alpha: Math.min(0.95, alpha * (1 + CITY_HALO.denser * city)),
    })),
    ...(city > 0 ? [{ width: CITY_HALO.core.width + 2 * city, alpha: CITY_HALO.core.alpha * city }] : []),
  ];
  const glyphsOf = (label: PlacedLabel) =>
    label.glyphs.map(({ ch, x, y, cos, sin, scale }) => ({
      t: "glyph" as const,
      text: ch,
      font: label.font,
      x,
      y,
      cos,
      sin,
      scale,
      rgb: label.rgb,
    }));
  for (const label of placed) {
    for (const glyph of glyphsOf(label)) sink.push("ink", { ...glyph, alpha: HALO_ALPHA, halo: HALO_WIDTH, erase: true });
    if (label.kind === "street" && city > 0) {
      // A road's name at a city's height keeps one narrow bed, so roofs beside it do not eat the letters.
      for (const glyph of glyphsOf(label)) {
        sink.push("letters", { ...glyph, rgb: paper, alpha: STREET_BED.alpha * city, halo: STREET_BED.width });
      }
    }
    if (label.kind !== "district" && label.kind !== "landmark") continue;
    for (const { width, alpha } of beds) {
      for (const glyph of glyphsOf(label)) sink.push("letters", { ...glyph, rgb: paper, alpha, halo: width });
    }
  }
  // After every bed of paper, so one name's halo never washes over another's letters.
  for (const label of placed) for (const glyph of glyphsOf(label)) sink.push("letters", { ...glyph, alpha: label.alpha });
}

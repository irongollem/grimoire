/*
 * Roads and what carries them over water (#1456). Trails are a pen line; lanes, streets and avenues are every
 * casing first and then the erase of every fill, so junctions clean themselves. A bridge or ford is laid on top.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { isIntact, roadFade, roadFadeAt } from "@/mapwright/lib/ink/decline";
import { frostOf } from "@/mapwright/lib/ink/declineFrost";
import { bridgeBroken, tuftOps } from "@/mapwright/lib/ink/declineLand";
import { cityness } from "@/mapwright/lib/ink/hands";
import { flat, isDraft, pathLength, pointAlong, ribbon, touches, viewRect, washShape } from "@/mapwright/lib/ink/inkGeometry";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { DrawInput, OpSink } from "@/mapwright/lib/ink/types";
import { chaikin } from "@/mapwright/lib/polyline";
import { idAt, quantise } from "@/mapwright/lib/town/params";
import { roadRunsAt } from "@/mapwright/lib/town/view";
import { ROAD_CLASSES, ROAD_WIDTHS } from "@/mapwright/public/town";
import type { Road } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const RETOUCH = stage("ink.ground.retouch");
const STONES = stage("ink.ground.stones");

/** Units a road's fill is never narrower than, by class: trail, lane, street, avenue. */
const FILL_FLOOR = [1.2, 2.2, 3, 4.2] as const;
/** At a city's height the floors grow by this much: a street is a pale lane the blocks stand either side of. */
const CITY_WIDEN = 0.7;
const JUNCTION_CELL = 20;
/** Units: where a retouch may start from a road's end, how far it may run, and how often one is tried. */
const RETOUCH_ENDS = 12;
const RETOUCH_REACH = 30;
const RETOUCH_STEP = 46;
/** How much of a broken bridge stands at each bank, as a share of its length. */
const STUB = 0.36;
/** What a faded road keeps: its casing's ink falls by this share of the fade, its paper knockout by this, and grass is washed over it. */
const FADE_INK = 0.55;
const FADE_WASH = 0.5;
const GRASS_WASH = 0.3;
/** The fade from which a road's casing is broken into dashes. */
const BROKEN_EDGE = 0.5;
/** Under frost: the fade at a run's middle from which snow lies over it, and how heavily. */
const DRIFT_FROM = 0.35;
const DRIFT_WASH = 0.6;

/** How far this stretch of road has faded at its middle: by class, and under a cause by how far out it lies. */
function fadeOf(input: DrawInput, run: Run): number {
  const [x, y] = run.metres[Math.floor(run.metres.length / 2)];
  return roadFadeAt(input.decline, input, run.cls, x, y);
}

/** One stretch of one class, smoothed, in metres and in sheet units. */
interface Run {
  road: string;
  cls: number;
  metres: Point[];
  units: Float32Array;
}

/** At a city's height streets are drawn wider than they stand, or the roofs close over them and the blocks are lost. */
function fillWidth(input: DrawInput, cls: number): number {
  const floor = FILL_FLOOR[cls] * (1 + CITY_WIDEN * cityness(input.sheet.k) * (cls === 0 ? 0 : 1));
  return Math.max(ROAD_WIDTHS[cls] * input.sheet.k, floor);
}

function edgeWidth(input: DrawInput, cls: number): number {
  const { sheet, hand } = input;
  // From a city's height every line is one step finer, or the casings read as a net laid over the houses.
  const weight = sheet.k < 0.8 ? (cls === 3 ? 2 : cls === 2 ? 1 : 0) : cls > 1 ? 2 : 1;
  return sheet.weight(weight) * hand.weightScale[weight];
}

function runsOf(input: DrawInput, roads: readonly Road[]): Run[] {
  const { t, sheet, hand } = input;
  const rect = viewRect(sheet, 30);
  const out: Run[] = [];
  for (const road of roads) {
    if (road.kind === "bridge" || !touches(rect, road.points)) continue;
    for (const run of roadRunsAt(road, t)) {
      if (!touches(rect, run.points)) continue;
      const metres = run.points.length > 2 ? chaikin(run.points, 2) : run.points;
      out.push({ road: road.id, cls: ROAD_CLASSES.indexOf(run.roadClass), metres, units: sheet.ring(metres, hand.wobble) });
    }
  }
  return out;
}

/** Stretches of class `cls` or more, neighbours that share a joint carried on as one line. */
function chainsFrom(runs: readonly Run[], cls: number): Float32Array[] {
  const chains: number[][] = [];
  let previous: Run | null = null;
  let current: number[] | null = null;
  for (const run of runs) {
    if (run.cls < cls) {
      previous = null;
      current = null;
      continue;
    }
    const joined =
      previous !== null &&
      current !== null &&
      previous.road === run.road &&
      previous.metres[previous.metres.length - 1][0] === run.metres[0][0] &&
      previous.metres[previous.metres.length - 1][1] === run.metres[0][1];
    if (joined && current) {
      for (let i = 2; i < run.units.length; i++) current.push(run.units[i]);
    } else {
      current = Array.from(run.units);
      chains.push(current);
    }
    previous = run;
  }
  return chains.map((chain) => Float32Array.from(chain));
}

/** Which cells of the map more than one road passes through. */
function junctionTest(roads: readonly Road[]): (x: number, y: number, road: string) => boolean {
  const cells = new Map<number, Set<string>>();
  const cell = (v: number) => Math.floor(v / JUNCTION_CELL);
  for (const road of roads) {
    for (const [x, y] of road.points) {
      const at = cell(x) * 100003 + cell(y);
      cells.set(at, (cells.get(at) ?? new Set()).add(road.id));
    }
  }
  return (x, y, road) => {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const ids = cells.get((cell(x) + dx) * 100003 + cell(y) + dy);
        if (ids && [...ids].some((id) => id !== road)) return true;
      }
    }
    return false;
  };
}

/** The pen goes back over the edge of a street here and there, never across a junction. Decided in metres. */
function retouch(input: DrawInput, runs: readonly Run[], atJunction: (x: number, y: number, road: string) => boolean): void {
  const { sheet, pen } = input;
  for (const run of runs) {
    if (run.cls < 2) continue;
    const path = flat(run.metres);
    const length = pathLength(path);
    const offset = (fillWidth(input, run.cls) / 2 + edgeWidth(input, run.cls) / 2) / sheet.k;
    const step = RETOUCH_STEP / sheet.k;
    for (let s = RETOUCH_ENDS / sheet.k; s + RETOUCH_REACH / sheet.k < length; s += step) {
      const start = pointAlong(path, s);
      const qx = quantise(start.x);
      const qy = quantise(start.y);
      const roll = (extra: number) => rand01(sheet.seed, RETOUCH, qx, qy, extra);
      if (roll(0) > 0.62) continue;
      const span = (14 + 16 * roll(1)) / sheet.k;
      const side = roll(2) < 0.5 ? -1 : 1;
      const points: number[] = [];
      let crossing = false;
      for (let d = 0; d <= span; d += 6 / sheet.k) {
        const at = pointAlong(path, s + d);
        const x = at.x - at.uy * side * offset;
        const y = at.y + at.ux * side * offset;
        if (atJunction(x, y, run.road)) crossing = true;
        points.push(sheet.x(x), sheet.y(y));
      }
      if (crossing || points.length < 4) continue;
      pen.line(points, false, { id: `retouch:${run.road}:${qx}_${qy}`, weight: 0, breaks: true, alpha: 0.8, key: keyAt(start.x, start.y, 4) });
    }
  }
}

export function inkRoads(input: DrawInput, sink: OpSink): void {
  const { town, sheet, hand, pen, brush } = input;
  const runs = runsOf(input, town.roads);
  pen.flush(sink, "ink");
  for (const run of runs) {
    if (run.cls !== 0) continue;
    const [x, y] = run.metres[0];
    pen.line(run.units, false, {
      id: idAt("trail:", x, y),
      weight: 1,
      rgb: input.mood.trailInk,
      alpha: 0.9 * (1 - FADE_INK * roadFade(input.decline, 0)),
      dash: hand.trail.style === "dots" ? "dots" : hand.trail.dash.map((metres) => Math.max(1.2, sheet.len(metres))),
      key: keyAt(x, y, 5),
    });
  }
  pen.flush(sink, "ink");

  const classes = [1, 2, 3].map((cls) => ({ cls, chains: chainsFrom(runs, cls), fill: fillWidth(input, cls) }));
  for (const { cls, chains, fill } of classes) {
    if (chains.length === 0) continue;
    sink.push("ink", {
      t: "stroke",
      shape: shapeOf(chains, false),
      rgb: hand.ink,
      alpha: (cls === 1 ? 0.7 - 0.25 * cityness(sheet.k) : 1) * hand.inkAlpha * (1 - FADE_INK * roadFade(input.decline, cls)),
      width: fill + 2 * edgeWidth(input, cls),
      cap: "round",
      join: "round",
      // A road that is fading has a broken edge: the casing in dashes, the grass over what is left.
      ...(roadFade(input.decline, cls) >= BROKEN_EDGE && { dash: [sheet.len(7), sheet.len(2.6)] as readonly number[] }),
    });
  }
  for (const { chains, fill } of classes) {
    if (chains.length === 0) continue;
    sink.push("ink", {
      t: "stroke",
      shape: shapeOf(chains, false),
      rgb: hand.paperRgb,
      alpha: 1,
      width: fill,
      cap: "round",
      join: "round",
      erase: true,
    });
  }
  if (!isDraft(input)) retouch(input, runs, junctionTest(town.roads));
  pen.flush(sink, "ink");
  if (!isIntact(input.decline)) {
    for (const run of runs) tuftOps(input, sink, run.units, `road:${run.road}`, fadeOf(input, run));
  }

  for (const { cls, fill } of classes) {
    const ribbons = runs.filter((run) => run.cls === cls).map((run) => ribbon(run.units, fill / 2, true));
    if (ribbons.length === 0) continue;
    const shape = washShape(ribbons);
    const fade = roadFade(input.decline, cls);
    brush.wash(shape, { id: `road:${cls}`, pigment: "paper", strength: (cls === 1 ? 0.9 : 1) * (1 - FADE_WASH * fade), knockout: true, key: keyAt(0, 0, cls) });
    if (frostOf(input)) {
      // Frost drifts the road over where it has faded: the grass wash is snow, and the outer stretches carry more of it.
      if (fade > 0) brush.wash(shape, { id: `road:${cls}:grass`, pigment: "snow", strength: GRASS_WASH * fade, key: keyAt(0, 0, 200 + cls) });
      const outer = runs.filter((run) => run.cls === cls && fadeOf(input, run) >= DRIFT_FROM).map((run) => ribbon(run.units, fill / 2, true));
      if (outer.length) brush.wash(washShape(outer), { id: `road:${cls}:drift`, pigment: "snow", strength: DRIFT_WASH, key: keyAt(0, 0, 300 + cls) });
    } else if (fade > 0) brush.wash(shape, { id: `road:${cls}:grass`, pigment: "green", strength: GRASS_WASH * fade, key: keyAt(0, 0, 200 + cls) });
    // A lane is earth; from a city's height every way is tinged with it, or the streets glare between the roofs.
    const warm = (cls === 1 ? 0.3 : 0) + (cls === 3 ? 0.15 : 0.3) * cityness(sheet.k);
    if (warm > 0) brush.wash(shape, { id: `road:${cls}:warm`, pigment: "earth", strength: warm, key: keyAt(0, 0, 100 + cls) });
  }
}

export function inkBridges(input: DrawInput, sink: OpSink): void {
  const { town, t, sheet, hand, pen, brush } = input;
  const draft = isDraft(input);
  const byId = new Map(town.roads.map((road) => [road.id, road]));
  for (const bridge of town.bridges) {
    const stage = bridge.stages[bridge.stages.length - 1];
    const [ax, ay] = bridge.a;
    const [bx, by] = bridge.b;
    if (!stage || !(sheet.visible(ax, ay, 30) || sheet.visible(bx, by, 30))) continue;
    const road = byId.get(bridge.road);
    const classes = road ? roadRunsAt(road, t).map((run) => ROAD_CLASSES.indexOf(run.roadClass)) : [];
    const cls = Math.max(1, ...classes);
    const fill = fillWidth(input, cls);
    const edge = edgeWidth(input, cls);
    const [x0, y0, x1, y1] = [sheet.x(ax), sheet.y(ay), sheet.x(bx), sheet.y(by)];
    const length = Math.sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0)) || 1;
    const [ux, uy] = [(x1 - x0) / length, (y1 - y0) / length];
    const [nx, ny] = [-uy, ux];
    pen.flush(sink, "ink");
    if (stage.kind === "ford") {
      const count = Math.min(12, Math.max(4, Math.ceil(length / 5)));
      const stones: number[] = [];
      for (let i = 0; i < count; i++) {
        const roll = (extra: number) => rand01(sheet.seed, STONES, quantise(ax), quantise(ay), i * 3 + extra);
        const along = ((i + 0.5) / count) * length;
        const across = (roll(0) - 0.5) * fill * 0.5;
        stones.push(x0 + ux * along + nx * across, y0 + uy * along + ny * across, Math.max(1.1, sheet.len(1.2)) * (0.8 + 0.4 * roll(1)));
      }
      sink.push("ink", {
        t: "discs",
        xyr: Float32Array.from(stones),
        rgb: hand.paperRgb,
        alpha: 1,
        outline: { rgb: hand.ink, alpha: hand.inkAlpha, width: sheet.weight(0) },
      });
      continue;
    }
    // A broken bridge is two stubs from the banks with the middle gone; a whole one is one span, exactly as it was.
    const broken = !isIntact(input.decline) && bridgeBroken(input, bridge.id, [(ax + bx) / 2, (ay + by) / 2]);
    const spans: { id: string; from: Point; to: Point }[] = broken
      ? [
          { id: ":a", from: [x0, y0], to: [x0 + (x1 - x0) * STUB, y0 + (y1 - y0) * STUB] },
          { id: ":b", from: [x1 - (x1 - x0) * STUB, y1 - (y1 - y0) * STUB], to: [x1, y1] },
        ]
      : [{ id: "", from: [x0, y0], to: [x1, y1] }];
    for (const span of spans) {
      const [sx0, sy0] = span.from;
      const [sx1, sy1] = span.to;
      const spanLength = broken ? Math.sqrt((sx1 - sx0) * (sx1 - sx0) + (sy1 - sy0) * (sy1 - sy0)) || 1 : length;
      const deck = [sx0, sy0, sx1, sy1];
      brush.wash(washShape([ribbon(deck, fill / 2 + edge / 2, false)]), {
        id: `bridge:${bridge.id}${span.id}`,
        pigment: "paper",
        strength: 1,
        knockout: true,
        key: keyAt(ax, ay, 10),
      });
      sink.push("ink", {
        t: "stroke",
        shape: shapeOf([deck], false),
        rgb: hand.paperRgb,
        alpha: 1,
        width: fill + 2 * edge,
        cap: "butt",
        join: "round",
        erase: true,
      });
      const rail = fill / 2 + edge / 2;
      for (const side of [-1, 1]) {
        pen.edges([sx0 + nx * rail * side, sy0 + ny * rail * side, sx1 + nx * rail * side, sy1 + ny * rail * side], false, {
          id: `bridge:${bridge.id}${span.id}:rail:${side}`,
          weight: 2,
          key: keyAt(ax, ay, 11 + side),
        });
      }
      for (const [i, [px, py]] of [[sx0, sy0], [sx1, sy1]].entries()) {
        pen.tick(px - nx * (rail + edge), py - ny * (rail + edge), px + nx * (rail + edge), py + ny * (rail + edge), {
          id: `bridge:${bridge.id}${span.id}:post:${i}`,
          weight: 2,
          key: keyAt(ax, ay, 14 + i),
        });
      }
      if (!draft && sheet.k > 0.8) {
        const planks = Math.floor(spanLength / 7);
        for (let i = 1; i < planks; i++) {
          const at = (i / planks) * spanLength;
          const [px, py] = [sx0 + ((sx1 - sx0) / spanLength) * at, sy0 + ((sy1 - sy0) / spanLength) * at];
          pen.tick(px - nx * rail, py - ny * rail, px + nx * rail, py + ny * rail, {
            id: `bridge:${bridge.id}${span.id}:plank:${i}`,
            weight: 0,
            alpha: 0.38,
            key: keyAt(ax, ay, 20 + i),
          });
        }
      }
    }
    if (broken) {
      // The span that went into the river: two planks adrift in the gap.
      const mid: Point = [(x0 + x1) / 2, (y0 + y1) / 2];
      for (const side of [-1, 1]) {
        const [px, py] = [mid[0] + nx * side * fill * 0.3, mid[1] + ny * side * fill * 0.3];
        pen.tick(px - ux * fill * 0.45, py - uy * fill * 0.45 + side * 1.2, px + ux * fill * 0.45, py + uy * fill * 0.45 - side * 1.2, {
          id: `bridge:${bridge.id}:drift:${side}`,
          weight: 1,
          alpha: 0.7,
          key: keyAt(ax, ay, 30 + side),
        });
      }
    }
    pen.flush(sink, "ink");
  }
  pen.flush(sink, "ink");
}

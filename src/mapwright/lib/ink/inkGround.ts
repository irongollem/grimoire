/*
 * The ground ink (#1456): everything under the buildings. Painter's order, bottom to top: relief hachures,
 * field strips, outlines and hedges, gardens, the woods, the brushed cliffs, the wash of water, banks and ripples, trails, road
 * casings and then the erase of each road's width (so junctions clean themselves), cliff stairs, squares,
 * bridges, walls. Cliffs, roads and bridges, water and walls are in their own files; the walls are re-exported here as this module's seam.
 *
 * Everything is keyed by position in metres and culled to the sheet, so a redraw of a grown town leaves what
 * was drawn as it was and a city of 50,000 costs what the sheet shows.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { isIntact, untouched } from "@/mapwright/lib/ink/decline";
import { houseHurt } from "@/mapwright/lib/ink/declineBuildings";
import { ashGround, charPlot } from "@/mapwright/lib/ink/declineAsh";
import { burntAt } from "@/mapwright/lib/ink/declineFire";
import { inkFlood, reedsIn, wetAt } from "@/mapwright/lib/ink/declineFlood";
import { frostOf } from "@/mapwright/lib/ink/declineFrost";
import { inkOvergrowth, lotFallen, scrubbed, scrubIn } from "@/mapwright/lib/ink/declineLand";
import { inkClimbs } from "@/mapwright/lib/ink/inkClimbs";
import { inkCliffStairs, inkCliffs, onCliffFace } from "@/mapwright/lib/ink/inkCliffs";
import { cornered, gridAt, isDraft, touches, viewRect, washShape } from "@/mapwright/lib/ink/inkGeometry";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { inkBridges, inkRoads } from "@/mapwright/lib/ink/inkRoads";
import { inkWalls } from "@/mapwright/lib/ink/inkWalls";
import { inkWoods } from "@/mapwright/lib/ink/inkWoods";
import { inkWater, washWater } from "@/mapwright/lib/ink/inkWater";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { DrawInput, OpSink } from "@/mapwright/lib/ink/types";
import { chaikin } from "@/mapwright/lib/polyline";
import { idAt, quantise } from "@/mapwright/lib/town/params";
import type { Point } from "@/mapwright/public/types";

export { inkTowers, inkWall, inkWalls } from "@/mapwright/lib/ink/inkWalls";
export type { WallStyle } from "@/mapwright/lib/ink/inkWalls";

const GARDEN = stage("ink.ground.garden");
const HACHURE = stage("ink.ground.hachure");

const FIELD_DASH = [4.2, 3.2] as const;
const HEDGE_DASH = [5.5, 2.4] as const;
/** A hachure shorter than this many units is stubble, not slope. */
const SHORTEST_HACHURE = 3;
/** Share of the slope's hachures that are drawn: all of them read as stubble on every field. */
const HACHURE_SHARE = 0.4;
const FURROW_SPACING = 3.2;
const FURROW_INSET = 1.5;
/** Units per metre below which a garden is wash only. */
const SHOW_GARDEN_EDGE = 0.55;

function key(x: number, y: number, extra = 0): number {
  return keyAt(x, y, extra);
}

function relief(input: DrawInput, sink: OpSink): void {
  const { town, t, sheet, hand, pen } = input;
  // From a city's height a hill is its wash; the strokes would only be grain.
  if (sheet.k < 0.8) return;
  const marks = town.outskirts.relief;
  // A cliff's face has its own hachures.
  const onFace = onCliffFace(input.cliffs ?? []);
  for (let i = 0; i + 3 < marks.length; i += 4) {
    const [x, y, fx, fy] = [marks[i], marks[i + 1], marks[i + 2], marks[i + 3]];
    if (!sheet.visible(x, y, 20) || gridAt(town.ground.reach, x, y) <= t || onFace(x, y)) continue;
    if (rand01(sheet.seed, HACHURE, quantise(x), quantise(y)) >= HACHURE_SHARE) continue;
    if (sheet.len(Math.sqrt((fx - x) * (fx - x) + (fy - y) * (fy - y))) < SHORTEST_HACHURE) continue;
    pen.line(
      sheet.ring(
        [
          [x, y],
          [fx, fy],
        ],
        hand.wobble,
      ),
      false,
      { id: idAt("relief:", x, y), weight: 0, alpha: 0.24, taper: true, key: key(x, y) },
    );
  }
  pen.flush(sink, "ink");
}

function fieldWash(shade: number, spring: boolean): { pigment: "straw" | "green" | "earth"; strength: number } {
  // Spring has more of the fields sown and coming up green.
  if (spring && shade < 0.62) return { pigment: "green", strength: 0.42 };
  if (shade < 0.3) return { pigment: "straw", strength: 0.3 };
  if (shade < 0.62) return { pigment: "green", strength: 0.27 };
  return { pigment: "earth", strength: shade < 0.85 ? 0.22 : 0.12 };
}

function fields(input: DrawInput, sink: OpSink): void {
  const { town, sheet, hand, pen, brush, mood } = input;
  const rect = viewRect(sheet, 60);
  const draft = isDraft(input);
  const near = town.outskirts.fields.filter((field) => field.ring.length >= 3 && touches(rect, field.ring));
  // A field nobody works goes to scrub: no furrows, the crop's colour gone to earth and grass.
  const fallow = (field: (typeof near)[number]) => !isIntact(input.decline) && scrubbed(input, idAt("field:", field.ring[0][0], field.ring[0][1]), field.ring[0]);
  // A burned field is black stubble until, in an abandoned town, the green comes back over it.
  const burnt = (field: (typeof near)[number]) => input.decline !== "abandoned" && !frostOf(input) && burntAt(input, field.ring[0][0], field.ring[0][1]) && !wetAt(input, field.ring[0][0], field.ring[0][1]);
  for (const field of near) {
    const [x, y] = field.ring[0];
    const shape = washShape([sheet.ring(field.ring, 0)]);
    if (burnt(field)) {
      const lines = field.strips.map((strip): [number, number, number, number] => [...strip[0], ...strip[strip.length - 1]]);
      const patches = charPlot(input, field.ring, sheet.k >= SHOW_GARDEN_EDGE ? lines : [], key(x, y));
      brush.wash(washShape(patches), { id: idAt("field:", x, y), pigment: "shadow", strength: 0.12, key: key(x, y) });
      continue;
    }
    if (fallow(field)) {
      if (frostOf(input)) brush.wash(shape, { id: idAt("field:", x, y), pigment: "snow", strength: 0.85, key: key(x, y) });
      else {
        brush.wash(shape, { id: idAt("field:", x, y), pigment: "earth", strength: 0.2, key: key(x, y) });
        brush.wash(shape, { id: idAt("scrub:", x, y), pigment: "green", strength: 0.16, key: key(x, y, 9) });
      }
      continue;
    }
    brush.wash(shape, { id: idAt("field:", x, y), ...fieldWash(field.shade, mood.mood.season === "spring"), key: key(x, y) });
  }
  for (const field of near) {
    const [x, y] = field.ring[0];
    const gone = !burnt(field) && fallow(field);
    if (gone && !wetAt(input, x, y)) scrubIn(input, sink, field.ring, 6);
    // Under snow a field shows only some of its furrows, every third, faint.
    const snowed = gone && frostOf(input);
    if (field.shade < 0.85 && !draft && (!gone || snowed)) {
      for (const [i, strip] of field.strips.entries()) {
        if (strip.length < 2 || (snowed && i % 3 !== 0)) continue;
        const line = strip.length > 2 ? chaikin(strip, 2) : strip;
        pen.line(sheet.ring(line, hand.wobble), false, {
          id: idAt("strip:", strip[0][0], strip[0][1]),
          weight: 0,
          alpha: 0.22,
          key: key(strip[0][0], strip[0][1]),
        });
      }
    }
    pen.line(sheet.ring(field.ring, hand.wobble), true, {
      id: idAt("fieldedge:", x, y),
      weight: 1,
      rgb: mood.greenInk,
      alpha: gone ? 0.3 : 0.62,
      breaks: true,
      key: key(x, y, 1),
      ...(hand.pen === "ruled" && { dash: FIELD_DASH }),
    });
  }
  for (const hedge of town.outskirts.hedges) {
    if (hedge.points.length < 2 || !touches(rect, hedge.points)) continue;
    const [x, y] = hedge.points[0];
    pen.line(sheet.ring(chaikin(hedge.points, 1), hand.wobble), false, {
      id: idAt("hedge:", x, y),
      weight: 1,
      rgb: mood.greenInk,
      alpha: 0.7,
      dash: HEDGE_DASH,
      breaks: true,
      key: key(x, y, 2),
    });
  }
  pen.flush(sink, "ink");
}

/** Lines across a ring, parallel to its longest side, clipped to it and kept clear of its edge. */
function furrows(ring: readonly Point[]): [number, number, number, number][] {
  let best = 0;
  let ux = 1;
  let uy = 0;
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    const length = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    if (length > best) {
      best = length;
      ux = (bx - ax) / length;
      uy = (by - ay) / length;
    }
  });
  const across = ring.map(([x, y]) => -x * uy + y * ux);
  const low = Math.min(...across);
  const count = Math.floor((Math.max(...across) - low) / FURROW_SPACING);
  const lines: [number, number, number, number][] = [];
  for (let i = 0; i < count; i++) {
    const level = low + ((i + 0.5) * (Math.max(...across) - low)) / count;
    const along: number[] = [];
    ring.forEach(([ax, ay], j) => {
      const [bx, by] = ring[(j + 1) % ring.length];
      const a = -ax * uy + ay * ux;
      const b = -bx * uy + by * ux;
      if ((a - level) * (b - level) <= 0 && a !== b) {
        const f = (level - a) / (b - a);
        along.push((ax + (bx - ax) * f) * ux + (ay + (by - ay) * f) * uy);
      }
    });
    if (along.length < 2) continue;
    const from = Math.min(...along) + FURROW_INSET;
    const to = Math.max(...along) - FURROW_INSET;
    if (to <= from) continue;
    lines.push([from * ux - level * uy, from * uy + level * ux, to * ux - level * uy, to * uy + level * ux]);
  }
  return lines;
}

function gardens(input: DrawInput, sink: OpSink): void {
  const { town, sheet, hand, pen, brush, mood } = input;
  const rect = viewRect(sheet, 20);
  const draft = isDraft(input);
  const tones: { paths: number[][] }[] = [{ paths: [] }, { paths: [] }];
  // A garden whose house fell is scrub: its own wash, no furrows and a fainter edge, the same lot in every layer.
  const wild: number[][] = [];
  const ash: number[][] = [];
  const houseOf = new Map(town.buildings.map((building) => [building.lot, building]));
  for (const lot of town.lots) {
    const garden = lot.garden;
    if (!garden || !touches(rect, garden.ring)) continue;
    const [x, y] = garden.ring[0];
    const house = houseOf.get(lot.id);
    // A garden is ash exactly when its house is burned.
    if (house && input.harm && !frostOf(input) && houseHurt(input, house) === "burned") {
      ash.push(...charPlot(input, garden.ring, sheet.k >= SHOW_GARDEN_EDGE ? furrows(garden.ring) : [], key(x, y)));
      continue;
    }
    const gone = !untouched(input) && lotFallen(input, house, lot.id, garden.ring[0]) && !wetAt(input, x, y);
    if (gone) {
      wild.push(Array.from(sheet.ring(garden.ring, 0)));
      if (sheet.k >= SHOW_GARDEN_EDGE) scrubIn(input, sink, garden.ring, 3);
      continue;
    }
    const tone = tones[rand01(sheet.seed, GARDEN, quantise(x), quantise(y)) < 0.5 ? 0 : 1];
    tone.paths.push(Array.from(sheet.ring(garden.ring, 0)));
    // At city scale a garden is a stain of wash: an outline would be the larger part of it.
    if (sheet.k < SHOW_GARDEN_EDGE) continue;
    pen.line(sheet.ring(garden.ring, hand.wobble), true, {
      id: idAt("garden:", x, y),
      weight: 0,
      rgb: mood.greenInk,
      alpha: 0.55,
      key: key(x, y),
    });
    if (draft || sheet.k <= 1.25) continue;
    for (const [ax, ay, bx, by] of furrows(garden.ring)) {
      pen.tick(sheet.x(ax), sheet.y(ay), sheet.x(bx), sheet.y(by), {
        id: idAt("furrow:", ax, ay),
        weight: 0,
        alpha: 0.24,
        key: key(ax, ay, 3),
      });
    }
  }
  // Keyed by the tone, not by the first garden in view: a pan must not retint the ones that stay.
  tones.forEach(({ paths }, i) => {
    if (paths.length === 0) return;
    brush.wash(washShape(paths), { id: `gardens:${i}`, pigment: "green", strength: i === 0 ? 0.24 : 0.2, key: key(0, 0, i) });
  });
  if (ash.length) brush.wash(washShape(ash), { id: "gardens:ash", pigment: "shadow", strength: 0.14, key: key(0, 0, 4) });
  if (wild.length && frostOf(input)) brush.wash(washShape(wild), { id: "gardens:snow", pigment: "snow", strength: 0.9, key: key(0, 0, 2) });
  else if (wild.length) {
    brush.wash(washShape(wild), { id: "gardens:scrub", pigment: "straw", strength: 0.24, key: key(0, 0, 2) });
    brush.wash(washShape(wild), { id: "gardens:scrub:green", pigment: "green", strength: 0.1, key: key(0, 0, 3) });
  }
  pen.flush(sink, "ink");
}

function squares(input: DrawInput, sink: OpSink): void {
  const { town, sheet, hand, pen, brush } = input;
  const rect = viewRect(sheet, 20);
  for (const square of town.squares) {
    const stage = square.stages[square.stages.length - 1];
    if (!stage || stage.ring.length < 3 || !touches(rect, stage.ring)) continue;
    const ring = cornered(stage.ring, hand.cornerJitter, sheet.seed);
    const [x, y] = stage.ring[0];
    const shape = washShape([sheet.ring(ring, 0)]);
    brush.wash(shape, { id: `${square.id}:paper`, pigment: "paper", strength: 1, knockout: true, key: key(x, y, 6) });
    if (stage.kind === "green") brush.wash(shape, { id: `${square.id}:green`, pigment: "green", strength: 0.35, key: key(x, y, 7) });
    const outline = sheet.ring(ring, hand.wobble);
    sink.push("ink", { t: "fill", shape: shapeOf([outline], true), rgb: hand.paperRgb, alpha: 1, erase: true });
    pen.edges(outline, true, { id: `square:${square.id}`, weight: 2, key: key(x, y, 8) });
    pen.flush(sink, "ink");
  }
}

/** The ground layer's wash and ink. Flushes the pen and the brush: nothing of it is left pending. */
export function inkGround(input: DrawInput, sink: OpSink): void {
  relief(input, sink);
  fields(input, sink);
  gardens(input, sink);
  inkWoods(input, sink);
  ashGround(input, sink);
  inkCliffs(input, sink);
  washWater(input);
  inkWater(input, sink);
  inkRoads(input, sink);
  inkCliffStairs(input, sink);
  inkClimbs(input, sink);
  squares(input, sink);
  inkBridges(input, sink);
  inkFlood(input, sink);
  inkWalls(input, sink);
  inkOvergrowth(input, sink);
  reedsIn(input, sink);
  input.brush.flush(sink);
}

/*
 * The lights of a dusk or a night (#1456, design 12): lit windows on a share of the houses and lamps along the
 * streets and avenues. Only built ground is lit: a window needs a house standing at `t`, a lamp a street already
 * a street, and never a lamp on water. Which houses glow and where a lamp stands come from position hashes, never
 * from the order they are met in, so a redraw of a grown town keeps every light it had. The monk's lit windows are
 * drawn with the houses themselves (`standing.ts`); this file gives them the glow and draws the lamps.
 */
import { stillLit } from "@/mapwright/lib/ink/decline";
import { houseWhere } from "@/mapwright/lib/ink/declineBuildings";
import { rand01, stage } from "@/mapwright/lib/hash";
import { flat, insideRings, pathLength, pointAlong, touches, viewRect } from "@/mapwright/lib/ink/inkGeometry";
import { centroidOf, longestEdge } from "@/mapwright/lib/ink/inkRoofs";
import { waterArea } from "@/mapwright/lib/ink/inkWater";
import type { MoodSpec } from "@/mapwright/lib/ink/moods";
import type { DrawInput, OpSink } from "@/mapwright/lib/ink/types";
import { clamp, quantise } from "@/mapwright/lib/town/params";
import { roadRunsAt } from "@/mapwright/lib/town/view";
import { ROAD_CLASSES, ROAD_WIDTHS } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const WINDOW = stage("ink.light.window");
const LAMP = stage("ink.light.lamp");

/** Metres between lamps by road class: trails and lanes have none. */
const LAMP_SPACING = [0, 0, 55, 35] as const;
/** Units a house's longest side must reach for a second window on its roof. */
const TWO_WINDOWS = 9;

/** The soft light round a lit mark: two faint discs, wide then close. `spots` is x, y, radius of the mark itself. */
export function lightGlow(sink: OpSink, spots: readonly number[], mood: MoodSpec, rgb = mood.lit.window): void {
  const g = mood.lit.glow;
  if (g <= 0 || !spots.length) return;
  const wide: number[] = [];
  const close: number[] = [];
  for (let i = 0; i + 2 < spots.length; i += 3) {
    wide.push(spots[i], spots[i + 1], spots[i + 2] * 4.2);
    close.push(spots[i], spots[i + 1], spots[i + 2] * 2.3);
  }
  sink.push("ink", { t: "discs", xyr: Float32Array.from(wide), rgb, alpha: 0.09 * g });
  sink.push("ink", { t: "discs", xyr: Float32Array.from(close), rgb, alpha: 0.17 * g });
}

function windows(input: DrawInput, sink: OpSink): void {
  const { town, t, sheet, mood, decline } = input;
  const share = mood.lit.windows;
  if (share <= 0) return;
  const spots: number[] = [];
  const marks: number[] = [];
  for (const building of town.buildings) {
    const part = building.parts[0];
    if (!part || building.born > t) continue;
    const [cx, cy] = centroidOf(part.ring);
    if (!sheet.visible(cx, cy, 8)) continue;
    if (rand01(sheet.seed, WINDOW, quantise(cx), quantise(cy), 0) >= share) continue;
    // A shell has no windows left, and a thinning town leaves most of its houses dark.
    if (decline && !stillLit(decline, building.id, houseWhere(input, building))) continue;
    const long = longestEdge(part.ring) * sheet.k;
    const r = clamp(long * 0.085, 0.8, 1.9) * mood.lit.size;
    const [r0, r1] = part.ridge;
    const at = long >= TWO_WINDOWS ? [0.3, 0.7] : [0.5];
    for (const f of at) {
      const x = sheet.x(r0[0] + (r1[0] - r0[0]) * f);
      const y = sheet.y(r0[1] + (r1[1] - r0[1]) * f);
      marks.push(x, y, r);
      spots.push(x, y, r);
    }
  }
  lightGlow(sink, spots, mood);
  if (marks.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(marks), rgb: mood.lit.window, alpha: 0.95 });
}

function lamps(input: DrawInput, sink: OpSink): void {
  const { town, t, sheet, mood, decline } = input;
  const share = mood.lit.lamps;
  if (share <= 0) return;
  const rect = viewRect(sheet, 20);
  const waters = town.water.map(waterArea).filter((rings) => rings.length > 0);
  const spots: number[] = [];
  const marks: number[] = [];
  for (const road of town.roads) {
    if (road.kind === "bridge" || !touches(rect, road.points)) continue;
    for (const run of roadRunsAt(road, t)) {
      const cls = ROAD_CLASSES.indexOf(run.roadClass);
      const spacing = LAMP_SPACING[cls];
      if (!spacing || !touches(rect, run.points)) continue;
      const path = flat(run.points);
      const length = pathLength(path);
      const [sx, sy] = run.points[0];
      const first = rand01(sheet.seed, LAMP, quantise(sx), quantise(sy), 0) * spacing;
      for (let d = first; d < length; d += spacing) {
        const along = pointAlong(path, d);
        const side = rand01(sheet.seed, LAMP, quantise(along.x), quantise(along.y), 1) < 0.5 ? -1 : 1;
        const reach = ROAD_WIDTHS[cls] / 2 + 0.4;
        const mx = along.x - along.uy * side * reach;
        const my = along.y + along.ux * side * reach;
        if (!sheet.visible(mx, my, 4)) continue;
        if (rand01(sheet.seed, LAMP, quantise(mx), quantise(my), 2) >= share) continue;
        if (decline && !stillLit(decline, `lamp:${quantise(mx)}_${quantise(my)}`, input.harm && { harm: input.harm, at: [mx, my] })) continue;
        if (waters.some((rings) => insideRings(rings, [mx, my] as Point))) continue;
        const x = sheet.x(mx);
        const y = sheet.y(my);
        const r = clamp(sheet.len(0.9), 1, 1.6) * mood.lit.size;
        marks.push(x, y, r);
        spots.push(x, y, r);
      }
    }
  }
  lightGlow(sink, spots, mood, mood.lit.lamp);
  if (marks.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(marks), rgb: mood.lit.lamp, alpha: 0.95 });
}

/** The roofs' lit windows (a plan only; the monk lights his own) and the lamps, over everything drawn on the ink. */
export function inkLights(input: DrawInput, sink: OpSink): void {
  if (input.mood.lit.windows <= 0 && input.mood.lit.lamps <= 0) return;
  if (input.hand.projection === "plan") windows(input, sink);
  lamps(input, sink);
}

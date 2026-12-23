/*
 * The region's small things (#1456, story 10, design 12 frame 08): hamlets, the tracks to them, and the fields round
 * them, drawn from the lists G2's `landDetail` made for the view. The lists already grow as the view narrows; what is
 * drawn here ramps with the view's width as well, so nothing the lists let in arrives at full size or full ink at once.
 * Fields are drawn under the rivers and roads, tracks with the roads, hamlets with the places. A land with no detail
 * (the whole land, or a caller that made none) draws none of it.
 */
import { falls } from "@/mapwright/lib/ink/decline";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { HOLDS } from "@/mapwright/lib/ink/land/landHarm";
import { charOf } from "@/mapwright/lib/ink/land/landHarmDraw";
import { drawRuns, roadRuns } from "@/mapwright/lib/ink/land/landRoads";
import { FIELD_MOST, ownersOf, readable } from "@/mapwright/lib/ink/land/landFarmland";
import { fieldOf } from "@/mapwright/lib/ink/land/landStampKit";
import { house, roofOf, type Plot } from "@/mapwright/lib/ink/land/landSymbols";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { Box, OpSink } from "@/mapwright/lib/ink/types";
import { rand01, stage } from "@/mapwright/lib/hash";
import { DETAIL_WIDTH, FIELDS_WIDTH, FRAME_WIDTH } from "@/mapwright/lib/land/detailParams";
import { classAt } from "@/mapwright/lib/land/eras";
import { lerp, smoothstep } from "@/mapwright/lib/town/params";

const HAMLET = stage("ink.land.hamlet");

/** Units: a hamlet's house at the widest view that has hamlets, and at the narrow end of the ramp. */
const HOUSE_LEAST = 0.55;
/** Metres of view width at which hamlets, tracks and fields have all come in. */
const HAMLETS_NEAR = 40_000;
/**
 * Wider than this a hamlet is one small house, drawn like a village's and named beside it; a cluster of two to four
 * houses at this scale is a black blob. Narrower, the cluster has room to be read.
 */
export const CLUSTER_WIDTH = HAMLETS_NEAR;
/** Units: the house a hamlet is on a view wider than `CLUSTER_WIDTH`, before the ramp's share. */
const SINGLE_HOUSE = 7.2;
const TRACKS_NEAR = FRAME_WIDTH;
const FIELDS_NEAR = FRAME_WIDTH;
const hamletSize = (width: number): number => HOUSE_LEAST + (1 - HOUSE_LEAST) * smoothstep(DETAIL_WIDTH, HAMLETS_NEAR, width);

/** A hamlet's houses: two to four, each offset from the hamlet's place by its own roll. */
function houses(draw: LandDraw, hx: number, hy: number, scale: number): { x: number; y: number; s: number }[] {
  const rx = Math.round(hx / 16);
  const ry = Math.round(hy / 16);
  const n = 2 + Math.floor(rand01(draw.sheet.seed, HAMLET, rx, ry, 0) * 3);
  const out: { x: number; y: number; s: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = rand01(draw.sheet.seed, HAMLET, rx, ry, 1 + 3 * i) * 2 - 1;
    const b = rand01(draw.sheet.seed, HAMLET, rx, ry, 2 + 3 * i);
    out.push({ x: hx + a * 7 * scale, y: hy + (b - 0.3) * 5.6 * scale + i * 0.6, s: (5.2 + 2.2 * rand01(draw.sheet.seed, HAMLET, rx, ry, 3 + 3 * i)) * scale });
  }
  return out.sort((p, q) => p.y - q.y);
}

/** The hamlets that exist at the year and stand in the view. */
export function hamletsIn(draw: LandDraw) {
  const { sheet, growth } = draw;
  return (draw.detail?.hamlets ?? []).filter((h) => h.born <= growth && sheet.visible(h.x, h.y, 10 / sheet.k));
}

/** Whether a hamlet has fallen at the land's decline: an ordinary place, the same deterministic answer as a village's. */
export function hamletFalls(draw: LandDraw, h: { id: string; x: number; y: number }): boolean {
  if (draw.harm) return draw.harm.fate(h, HOLDS.other) !== undefined;
  return falls(draw.options.decline, h.id, HOLDS.other);
}

/** The hamlets of the view that have fallen: drawn as ruins by the settlements' pass, lettered in italic. */
export function fallenHamlets(draw: LandDraw) {
  return hamletsIn(draw).filter((h) => hamletFalls(draw, h));
}

/** The boxes of the hamlets, for the lettering to keep clear of. */
export function hamletBoxes(draw: LandDraw): Box[] {
  const { sheet } = draw;
  const scale = hamletSize(draw.view.width);
  return hamletsIn(draw).map((h) => {
    const x = sheet.x(h.x);
    const y = sheet.y(h.y);
    return { x0: x - 11 * scale, y0: y - 8 * scale, x1: x + 11 * scale, y1: y + 5 * scale };
  });
}

/** Hamlets: a few small houses on a pad, in the hand and culture of the sheet. */
export function drawHamlets(draw: LandDraw, sink: OpSink): void {
  const hamlets = hamletsIn(draw).filter((h) => !hamletFalls(draw, h));
  if (hamlets.length === 0) return;
  const { sheet, brush, pen, hand } = draw;
  const scale = hamletSize(draw.view.width);
  const plot: Plot = { draw, knock: [], mx: 0, my: 0 };
  for (const h of hamlets) {
    const x = sheet.x(h.x);
    const y = sheet.y(h.y);
    plot.mx = h.x;
    plot.my = h.y;
    if (draw.view.width > CLUSTER_WIDTH) {
      house(plot, x - 1, y + 3, SINGLE_HOUSE * (0.8 + 0.2 * scale), roofOf(draw, false));
      continue;
    }
    for (const home of houses(draw, x, y, scale)) house(plot, home.x, home.y, home.s, roofOf(draw, false));
  }
  brush.flush(sink);
  sink.push("ink", { t: "fill", shape: shapeOf(plot.knock, true), rgb: hand.paperRgb, alpha: 1, erase: true });
  pen.flush(sink, "ink");
}

/** The tracks to the hamlets: dotted, as the base land's own tracks are, and coming in with the view. */
export function drawTracks(draw: LandDraw, sink: OpSink): void {
  const { growth, view } = draw;
  const tracks = (draw.detail?.tracks ?? []).filter((t) => t.born <= growth);
  if (tracks.length === 0) return;
  const fade = smoothstep(DETAIL_WIDTH, TRACKS_NEAR, view.width);
  const runs = tracks.flatMap((road) => roadRuns({ road, classes: road.points.map((_, v) => classAt(road, growth, v)) }));
  drawRuns(draw, sink, runs, fade);
}

/** Tilled land (a wash of straw, furrowed) and pasture (a light green, dotted), under the roads and the rivers. */
export function drawFields(draw: LandDraw, sink: OpSink): void {
  const { sheet, growth, hand, pen, brush, view } = draw;
  const fields = (draw.detail?.fields ?? []).filter((f) => f.born <= growth && sheet.visible(f.ring[0][0], f.ring[0][1], 3000 + FIELD_MOST * 500));
  if (fields.length === 0) return;
  const fade = smoothstep(FIELDS_WIDTH, FIELDS_NEAR, view.width);
  const land = fieldOf(draw);
  const owners = ownersOf(draw);
  const dots: number[] = [];
  for (const field of fields) {
    const ring = readable(field.ring, owners.get(field.of) ?? null, view.width);
    // A field that would run into the water is left out whole; a half field is worse than none.
    if (!ring.every(([x, y]) => land.at(x, y) && land.height() > 0)) continue;
    const q = sheet.ring(ring, hand.wobble);
    const key = keyAt(field.ring[0][0], field.ring[0][1], 95);
    const burnt = draw.harm?.cause === "fire" && draw.harm.burned(field.ring[0][0], field.ring[0][1]);
    if (burnt) brush.wash(shapeOf([q], true), { id: "field", pigment: "shadow", strength: 0.1 * fade, key });
    else brush.wash(shapeOf([q], true), { id: "field", pigment: field.kind === "tilled" ? "straw" : "green", strength: (field.kind === "tilled" ? 0.5 : 0.3) * fade, key });
    pen.line(q, true, { id: "field", weight: 0, alpha: (burnt ? 0.3 : 0.5) * fade, key, breaks: burnt });
    if (burnt) {
      // Black stubble in the rows that were furrows or grass.
      const rgb = charOf(draw);
      for (let n = 1; n < 7; n++) {
        const g = n / 7;
        pen.line([lerp(q[0], q[6], g), lerp(q[1], q[7], g), lerp(q[2], q[4], g), lerp(q[3], q[5], g)], false, { id: "stubble", weight: 1, rgb, alpha: 0.75 * fade, dash: [1.6, 2.2 + (n % 3)], key: key + n });
      }
    } else if (field.kind === "tilled") {
      for (let n = 1; n < 5; n++) {
        const g = n / 5;
        pen.line([lerp(q[0], q[6], g), lerp(q[1], q[7], g), lerp(q[2], q[4], g), lerp(q[3], q[5], g)], false, { id: "furrow", weight: 0, alpha: 0.28 * fade, key: key + n });
      }
    } else {
      for (let n = 0; n < 3; n++) dots.push(lerp(q[0], q[4], 0.25 + 0.25 * n), lerp(q[1], q[5], 0.3 + 0.2 * (n % 2)), 0.5);
    }
  }
  brush.flush(sink);
  if (dots.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(dots), rgb: hand.ink, alpha: 0.4 * fade });
  pen.flush(sink, "ink");
}

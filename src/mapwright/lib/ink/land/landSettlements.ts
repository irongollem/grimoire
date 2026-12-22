/*
 * The places of a land at a year (#1456, story 10, design 12 frames 07 and 08): a village, a town, a city and a
 * capital, each from the year it was founded, and growing through the tiers as the year passes (a village at its birth, a
 * tier more each fifth of a year, up to its own). The surveyor marks them as a map does, with a ring or a square; the
 * quill and the monk draw them standing up, in a few houses and towers, as the canvas did. Passes and ruins the model
 * names are marked here too. Nothing here ever vanishes at the whole land: the smallest mark is three units wide.
 */
import { boxGrid } from "@/mapwright/lib/ink/collide";
import { causeOf, falls } from "@/mapwright/lib/ink/decline";
import { driftDiscs, frostOf } from "@/mapwright/lib/ink/declineFrost";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { dryDraw } from "@/mapwright/lib/ink/land/landLakes";
import { HOLDS } from "@/mapwright/lib/ink/land/landHarm";
import { smokeAt, sootAt, waterAt } from "@/mapwright/lib/ink/land/landHarmDraw";
import { canvasScale, fieldOf, tierAt } from "@/mapwright/lib/ink/land/landStampKit";
import { drawHamlets, fallenHamlets, hamletBoxes } from "@/mapwright/lib/ink/land/landRegion";
import { house, roofOf, tower, type Plot } from "@/mapwright/lib/ink/land/landSymbols";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { Box, OpSink } from "@/mapwright/lib/ink/types";
import { landAt } from "@/mapwright/lib/land/eras";
import { rand01, stage } from "@/mapwright/lib/hash";
import { smoothstep } from "@/mapwright/lib/town/params";
import { direction } from "@/mapwright/lib/trig";
import type { LandFort, LandSettlement } from "@/mapwright/public/land";

const WINDOW = stage("ink.land.window");

/** Units on the 1600-wide sheet (the canvas's pixels at 1000 wide, times 1.6): a place's radius by tier, on the whole land. A nearer view draws them up to `ZOOM_GAIN` times as large. */
const RADIUS = [4.8, 10.4, 17.6, 24] as const;
const MARK = [4.2, 6.4, 8.8, 11.2] as const;
const ZOOM_GAIN = 1;
/** A place drawn at this radius or more is houses and towers; under it is a mark. */
const DETAILED_FROM = 7.2;
const ELLIPSE = Array.from({ length: 12 }, (_, i) => direction((i / 12) * 2 * Math.PI)).flat();

export interface Placed {
  s: LandSettlement;
  tier: number;
  /** Sheet units. */
  x: number;
  y: number;
  r: number;
  detailed: boolean;
  /** Fallen in the land's decline: drawn as a ruin and lettered in italic, never moved into the model's ruins. */
  fallen: boolean;
  /** What took it: fire or water, or just the fall. */
  fate?: Fate;
}

export type Fate = "burned" | "drowned" | "fallen";

/** What has become of the settlement at this decline: one answer by the place, so it only ever grows with the step. */
export function settlementFate(draw: LandDraw, s: LandSettlement): Fate | undefined {
  const { decline } = draw.options;
  if (decline === "none") return undefined;
  const seat = s.tier === 3 || draw.model.realms.some((r) => r.seat === s.id);
  const holds = seat ? HOLDS.seat : s.tier === 2 ? HOLDS.city : HOLDS.other;
  if (draw.harm) return draw.harm.fate(s, holds);
  return falls(decline, s.id, holds) ? "fallen" : undefined;
}

const placed = new WeakMap<LandDraw, Placed[]>();

/** The places that exist at the year, far to near, each at the tier the year has grown it to. */
export function placeSettlements(draw: LandDraw): Placed[] {
  const held = placed.get(draw);
  if (held) return held;
  const { sheet, hand } = draw;
  const zoom = 1 + ZOOM_GAIN * smoothstep(1.5, 5, canvasScale(draw));
  const out: Placed[] = [];
  for (const s of landAt(draw.model, draw.growth).settlements) {
    if (!sheet.visible(s.x, s.y, 20 / sheet.k)) continue;
    const tier = tierAt(s, draw.growth);
    if (tier < 0) continue;
    const r = RADIUS[tier] * zoom;
    const fate = settlementFate(draw, s);
    const fallen = fate !== undefined;
    out.push({ s, tier, x: sheet.x(s.x), y: sheet.y(s.y), r, detailed: !fallen && hand.id !== "surveyor" && r >= DETAILED_FROM, fallen, fate });
  }
  out.sort((a, b) => a.y - b.y);
  placed.set(draw, out);
  return out;
}

const markRadius = (draw: LandDraw, tier: number): number => MARK[tier] * (1 + ZOOM_GAIN * 0.5 * smoothstep(1.5, 5, canvasScale(draw)));

/** The box a place takes on the sheet, for the lettering to keep clear of. */
export function boxOf(draw: LandDraw, p: Placed): Box {
  if (p.fallen) {
    const rr = RUIN_REACH * ruinZoom(draw) * (1 + 0.25 * p.tier);
    return { x0: p.x - rr, y0: p.y - rr, x1: p.x + rr, y1: p.y + rr * 0.8 };
  }
  if (p.detailed) return { x0: p.x - p.r * 1.3, y0: p.y - p.r * (p.tier >= 2 ? 1.5 : 1), x1: p.x + p.r * 1.3, y1: p.y + p.r * 0.6 };
  const rr = markRadius(draw, p.tier) + 2;
  return { x0: p.x - rr, y0: p.y - rr, x1: p.x + rr, y1: p.y + rr };
}

/** The border forts of the view that are built by the year; none where the zoning is off or the land has no history. */
export function fortsShown(draw: LandDraw): LandFort[] {
  const { history } = draw.model;
  if (!history || draw.options.zoning === "off") return [];
  return history.forts.filter((f) => f.born <= draw.growth && draw.sheet.visible(f.x, f.y, 20 / draw.sheet.k));
}

/** Units: a fort's own scale, larger on a nearer view. */
export const fortScale = (draw: LandDraw): number => FORT_UNITS * (1 + 0.5 * smoothstep(1.5, 5, canvasScale(draw)));
const FORT_UNITS = 4.6;

/** A fort where its mark is drawn, in sheet units. */
export interface FortSpot {
  fort: LandFort;
  x: number;
  y: number;
}

export function fortBox(draw: LandDraw, { x, y }: { x: number; y: number }): Box {
  const z = fortScale(draw);
  return { x0: x - 3.4 * z, y0: y - 4.6 * z, x1: x + 3.4 * z, y1: y + 1.8 * z };
}

/** Where a crowded fort's mark may move to, in the fort's own units: near first, then twice as far. */
const DIAGONAL = 0.7071;
const SHIFTS = [
  [0, 0],
  ...[4, 7].flatMap((far) =>
    [[0, -1], [1, 0], [-1, 0], [0, 1], [DIAGONAL, -DIAGONAL], [-DIAGONAL, -DIAGONAL], [DIAGONAL, DIAGONAL], [-DIAGONAL, DIAGONAL]].map(([x, y]) => [x * far, y * far]),
  ),
];

/**
 * Where each fort of the view is drawn, clear of `blocked` (the names, the places' marks and the furniture) and of each
 * other: the names come first. A fort with no room near its spot on the land is left out of this view.
 */
export function placeForts(draw: LandDraw, blocked: readonly Box[]): FortSpot[] {
  const forts = [...fortsShown(draw)].sort((a, b) => a.born - b.born || (a.id < b.id ? -1 : 1));
  if (forts.length === 0) return [];
  const { sheet } = draw;
  const taken = boxGrid<Box>();
  for (const box of blocked) taken.add(box, box);
  const ground = fieldOf(dryDraw(draw));
  const z = fortScale(draw);
  const out: FortSpot[] = [];
  for (const fort of forts) {
    for (const [dx, dy] of SHIFTS) {
      const x = sheet.x(fort.x) + dx * z;
      const y = sheet.y(fort.y) + dy * z;
      // A mark moved off its spot still stands on land.
      const mx = sheet.view.cx + (x - sheet.width / 2) / sheet.k;
      const my = sheet.view.cy + (y - sheet.height / 2) / sheet.k;
      if ((dx !== 0 || dy !== 0) && !(ground.at(mx, my) && ground.height() > 0)) continue;
      const box = fortBox(draw, { x, y });
      if (taken.hits(box).length > 0) continue;
      taken.add(box, box);
      out.push({ fort, x, y });
      break;
    }
  }
  return out;
}

/** What every place, pass, ruin and hamlet of the view takes on the sheet. A fort takes room only after the names (`placeForts`). */
export function settlementBoxes(draw: LandDraw): Box[] {
  const { sheet } = draw;
  const boxes = placeSettlements(draw).map((p) => boxOf(draw, p));
  for (const m of [...draw.model.passes, ...draw.model.ruins]) {
    if (sheet.visible(m.x, m.y, 20 / sheet.k)) boxes.push({ x0: sheet.x(m.x) - 4, y0: sheet.y(m.y) - 5, x1: sheet.x(m.x) + 4, y1: sheet.y(m.y) + 4 });
  }
  return [...boxes, ...hamletBoxes(draw)];
}

function drawDetailed(draw: LandDraw, sink: OpSink, p: Placed): void {
  const { s, tier, x, y, r } = p;
  const { pen, brush, mood } = draw;
  const plot: Plot = { draw, knock: [], mx: s.x, my: s.y };
  const capital = tier === 3;
  const roof = roofOf(draw, capital);
  const pad: number[] = [];
  for (let i = 0; i < ELLIPSE.length; i += 2) pad.push(x + ELLIPSE[i] * r * 1.25, y + r * 0.1 + ELLIPSE[i + 1] * r * 0.5);
  plot.knock.push(pad);
  brush.wash(shapeOf([pad], true), { id: "place", pigment: "paper", strength: 1, knockout: true, key: keyAt(s.x, s.y, 20) });
  if (tier === 0) {
    house(plot, x - r * 0.4, y + r * 0.3, r * 1.3, roof);
    if (rand01(draw.sheet.seed, WINDOW, Math.round(s.x / 64), Math.round(s.y / 64), 9) < 0.6) house(plot, x + r * 0.5, y + r * 0.55, r * 1.05, roof);
  } else if (tier === 1) {
    house(plot, x - r * 0.9, y, r * 0.8, roof);
    tower(plot, x + r * 0.15, y - r * 0.05, r * 0.3, r * 0.9, draw.mood.roof("earth"));
    house(plot, x + r * 0.35, y + r * 0.1, r * 0.75, roof);
    house(plot, x - r * 0.35, y + r * 0.45, r * 0.85, roof);
  } else {
    house(plot, x - r * 0.75, y - r * 0.28, r * 0.5, roof);
    house(plot, x - r * 0.1, y - r * 0.36, r * 0.52, roof);
    house(plot, x + r * 0.42, y - r * 0.26, r * 0.5, roof);
    tower(plot, x + r * 0.05, y - r * 0.3, r * 0.2, r * (capital ? 1 : 0.72), capital ? "rubric" : draw.mood.roof("earth"));
    if (capital) tower(plot, x - r * 0.45, y - r * 0.28, r * 0.24, r * 0.72, null);
    // The wall, with its gate between two towers.
    const wall = [x - r * 1.05, y - r * 0.26, x + r * 1.05, y - r * 0.26, x + r * 1.05, y + r * 0.14, x - r * 1.05, y + r * 0.14];
    plot.knock.push(wall);
    brush.wash(shapeOf([wall], true), { id: "wall", pigment: "stone", strength: 0.7, key: keyAt(s.x, s.y, 21) });
    pen.edges(wall, true, { id: "wall", weight: 1, key: keyAt(s.x, s.y, 22) });
    for (let n = 0; n < 5; n++) {
      const bx = x - r * 0.78 + n * r * 0.39;
      pen.line([bx, y - r * 0.26, bx, y + r * 0.14], false, { id: "wall:ticks", weight: 0, alpha: 0.55, key: keyAt(s.x, s.y, 23 + n) });
    }
    tower(plot, x - r * 1.05, y + r * 0.16, r * 0.3, r * 0.66, null);
    tower(plot, x + r * 1.05, y + r * 0.16, r * 0.3, r * 0.66, null);
    const gate = [x - r * 0.13, y + r * 0.14, x - r * 0.13, y - r * 0.04];
    for (let i = 0; i <= 4; i++) {
      const [dx, dy] = direction(Math.PI + (i / 4) * Math.PI);
      gate.push(x + dx * r * 0.13, y - r * 0.04 + dy * r * 0.13);
    }
    gate.push(x + r * 0.13, y + r * 0.14);
    sink.push("ink", { t: "fill", shape: shapeOf([gate], true), rgb: draw.hand.ink, alpha: 0.8 });
    if (capital) {
      const fx = x + r * 0.05;
      const fy = y - r * 0.3 - r - r * 0.3;
      pen.line([fx, fy, fx, fy - r * 0.36], false, { id: "flag", weight: 1, key: keyAt(s.x, s.y, 30) });
      sink.push("ink", { t: "fill", shape: shapeOf([[fx, fy - r * 0.36, fx + r * 0.34, fy - r * 0.27, fx, fy - r * 0.18]], true), rgb: mood.tones.rubric, alpha: 1 });
    }
  }
  brush.flush(sink);
  // What was behind the place is knocked out of the ink, then the place's own lines are laid.
  sink.push("ink", { t: "fill", shape: shapeOf(plot.knock, true), rgb: draw.hand.paperRgb, alpha: 1, erase: true });
  pen.flush(sink, "ink");
  lights(draw, sink, p);
}

/** At dusk and night a few windows are lit: warm points on the houses. */
function lights(draw: LandDraw, sink: OpSink, p: Placed): void {
  const { lit } = draw.mood;
  if (lit.windows <= 0) return;
  const count = Math.round(lit.windows * (2 + 2 * p.tier));
  const dots: number[] = [];
  for (let n = 0; n < count; n++) {
    const a = rand01(draw.sheet.seed, WINDOW, Math.round(p.s.x / 64), Math.round(p.s.y / 64), n) * 2 - 1;
    const b = rand01(draw.sheet.seed, WINDOW, Math.round(p.s.x / 64), Math.round(p.s.y / 64), 100 + n);
    dots.push(p.x + a * p.r * 0.9, p.y - p.r * (0.1 + 0.35 * b), 0.55 * lit.size);
  }
  if (dots.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(dots), rgb: lit.window, alpha: 0.95 });
}

/** A village's house on the sheet: walls and a roof as one outline, its middle at (x, y), `r` the mark's radius. */
export function villageHouse(x: number, y: number, r: number): number[] {
  return [x - r * 0.8, y + r * 0.7, x - r * 0.8, y - r * 0.1, x, y - r * 0.95, x + r * 0.8, y - r * 0.1, x + r * 0.8, y + r * 0.7];
}

/** The marks of a map: a ring for a village, a ringed dot for a town, a square for a city, a red square for a capital. */
function drawMarks(draw: LandDraw, sink: OpSink, marks: readonly Placed[]): void {
  const { hand, mood } = draw;
  const outline = { rgb: hand.ink, alpha: hand.inkAlpha, width: 1 };
  const rings = (tier: number) => marks.filter((p) => p.tier === tier);
  const discs = (list: readonly Placed[], radius: (p: Placed) => number, rgb: typeof hand.ink) => {
    if (list.length === 0) return;
    sink.push("ink", { t: "discs", xyr: Float32Array.from(list.flatMap((p) => [p.x, p.y, radius(p)])), rgb, alpha: 1, outline });
  };
  // A village is a little house: a body under a roof, in ink on paper, never a bare dot.
  const villages = rings(0);
  if (villages.length) {
    const polys = villages.map((p) => villageHouse(p.x, p.y, markRadius(draw, 0)));
    sink.push("ink", { t: "fill", shape: shapeOf(polys, true), rgb: hand.paperRgb, alpha: 1 });
    sink.push("ink", { t: "stroke", shape: shapeOf(polys, true), rgb: hand.ink, alpha: hand.inkAlpha, width: 1.1, cap: "round", join: "miter" });
  }
  discs(rings(1), (p) => markRadius(draw, p.tier), hand.paperRgb);
  const squares = (list: readonly Placed[], rgb: typeof hand.ink) => {
    if (list.length === 0) return;
    const polys = list.map((p) => {
      const rr = markRadius(draw, p.tier);
      return [p.x - rr, p.y - rr, p.x + rr, p.y - rr, p.x + rr, p.y + rr, p.x - rr, p.y + rr];
    });
    sink.push("ink", { t: "fill", shape: shapeOf(polys, true), rgb, alpha: 1 });
    sink.push("ink", { t: "stroke", shape: shapeOf(polys, true), rgb: hand.ink, alpha: hand.inkAlpha, width: 1.4, cap: "round", join: "miter" });
  };
  squares(rings(2), hand.paperRgb);
  squares(rings(3), mood.tones.rubric);
  // The dot in the middle of a town and a city; a capital's is paper.
  for (const [tier, rgb, share] of [[1, hand.ink, 0.36], [2, hand.ink, 0.36], [3, hand.paperRgb, 0.42]] as const) {
    const list = rings(tier);
    if (list.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(list.flatMap((p) => [p.x, p.y, markRadius(draw, tier) * share])), rgb, alpha: 1 });
  }
}

/** Sheet units a ruin's glyph reaches from its middle, at the whole land and at a ruin's own scale of 1. */
const RUIN_REACH = 4.2;
const ruinZoom = (draw: LandDraw): number => 1 + ZOOM_GAIN * smoothstep(1.5, 5, canvasScale(draw));

/** A ruin's glyph: a tower broken at the top and two columns left standing. `x`, `y` are sheet units, `z` the glyph's scale. */
export function ruinGlyph(draw: LandDraw, sink: OpSink, mx: number, my: number, x: number, y: number, z: number): void {
  const { pen } = draw;
  const broken = [x - z * 1.5, y + z * 1.2, x - z * 1.5, y - z * 1.6, x - z * 0.7, y - z * 0.9, x - z * 0.1, y - z * 1.9, x + z * 0.6, y - z * 1.0, x + z * 1.2, y - z * 1.5, x + z * 1.2, y + z * 1.2];
  sink.push("ink", { t: "fill", shape: shapeOf([[...broken]], true), rgb: draw.hand.paperRgb, alpha: 1, erase: true });
  pen.line(broken, false, { id: "ruin", weight: 1, key: keyAt(mx, my, 28) });
  pen.line([x - z * 1.7, y + z * 1.3, x + z * 1.5, y + z * 1.3], false, { id: "ruin:base", weight: 0, key: keyAt(mx, my, 29) });
  for (const side of [0, 1]) {
    const cx = x + z * (2.5 + side * 1.3);
    pen.line([cx, y + z * 1.3, cx, y - z * (0.3 + 0.3 * side)], false, { id: "ruin:column", weight: 1, key: keyAt(mx, my, 40 + side) });
  }
  pen.flush(sink, "ink");
}

/** Fallen settlements: the ruin glyph at the size of the place it was, and under frost the snow drifted over its foot. */
function drawFallen(draw: LandDraw, sink: OpSink, fallen: readonly Placed[]): void {
  const zoom = ruinZoom(draw);
  for (const p of fallen) ruinGlyph(draw, sink, p.s.x, p.s.y, p.x, p.y, 1.6 * zoom * (1 + 0.25 * p.tier));
  const lost = fallenHamlets(draw).map((h) => ({ mx: h.x, my: h.y, x: draw.sheet.x(h.x), y: draw.sheet.y(h.y), fate: draw.harm?.fate(h, HOLDS.other) }));
  for (const h of lost) ruinGlyph(draw, sink, h.mx, h.my, h.x, h.y, 1.6 * zoom);
  const marked = [
    ...fallen.map((p) => ({ mx: p.s.x, my: p.s.y, x: p.x, y: p.y, z: 1.6 * zoom * (1 + 0.25 * p.tier), fate: p.fate })),
    ...lost.map((h) => ({ ...h, z: 1.6 * zoom })),
  ];
  for (const m of marked) {
    if (m.fate === "drowned") waterAt(draw, sink, m.x, m.y, m.z, m.mx, m.my);
    if (m.fate !== "burned") continue;
    sootAt(draw, sink, m.x, m.y, m.z, m.mx, m.my);
    // Still smoking only while the fire is fresh, and not while a slider moves.
    if (draw.harm?.decline === "waning" && draw.quality !== "draft") smokeAt(draw, sink, m.x, m.y, m.z, m.mx, m.my);
  }
  if (!frostOf({ cause: causeOf(draw.options.decline, draw.options.cause) })) return;
  const drifts = [...fallen.map((p) => ({ x: p.x, y: p.y, z: 1.6 * zoom * (1 + 0.25 * p.tier) })), ...lost.map((h) => ({ x: h.x, y: h.y, z: 1.6 * zoom }))].flatMap(({ x, y, z }) => [
    x - z * 1.2, y + z * 1.5, z * 1.1, x + z * 1.6, y + z * 1.6, z * 0.8,
  ]);
  driftDiscs(draw, sink, drifts);
}

/** The places the water has reached and not taken: they stand with it round their feet. */
function drawWet(draw: LandDraw, sink: OpSink, standing: readonly Placed[]): void {
  const { harm } = draw;
  if (harm?.cause !== "flood") return;
  for (const p of standing) {
    if (harm.depth(p.s.x, p.s.y) <= 0) continue;
    // Under the mark, never through it.
    const r = p.detailed ? p.r * 0.5 : markRadius(draw, p.tier);
    waterAt(draw, sink, p.x, p.y + r * 0.7, r / 2.4, p.s.x, p.s.y);
  }
}

/** A pass: a notch between two hills. A ruin: a tower broken at the top and two columns left standing. */
function drawMarksOnTheLand(draw: LandDraw, sink: OpSink): void {
  const { pen, sheet } = draw;
  const zoom = 1 + ZOOM_GAIN * smoothstep(1.5, 5, canvasScale(draw));
  for (const m of draw.model.passes) {
    if (!sheet.visible(m.x, m.y, 20 / sheet.k)) continue;
    const x = sheet.x(m.x);
    const y = sheet.y(m.y);
    const z = 2.4 * zoom;
    pen.line([x - z, y - z * 0.7, x, y + z * 0.35, x + z, y - z * 0.7], false, { id: "pass", weight: 1, key: keyAt(m.x, m.y, 25) });
    pen.line([x - z * 1.5, y - z * 1.25, x - z * 0.9, y - z * 1.9], false, { id: "pass:tick", weight: 0, alpha: 0.7, key: keyAt(m.x, m.y, 26) });
    pen.line([x + z * 1.5, y - z * 1.25, x + z * 0.9, y - z * 1.9], false, { id: "pass:tick", weight: 0, alpha: 0.7, key: keyAt(m.x, m.y, 27) });
  }
  for (const m of draw.model.ruins) {
    if (!sheet.visible(m.x, m.y, 20 / sheet.k)) continue;
    ruinGlyph(draw, sink, m.x, m.y, sheet.x(m.x), sheet.y(m.y), 1.6 * zoom);
  }
  pen.flush(sink, "ink");
}

/** The settlements that exist at the year, far to near, then the passes and ruins the land has. */
export function drawSettlements(draw: LandDraw, sink: OpSink): void {
  const all = placeSettlements(draw);
  drawMarks(draw, sink, all.filter((p) => !p.detailed && !p.fallen));
  for (const p of all) if (p.detailed) drawDetailed(draw, sink, p);
  drawFallen(draw, sink, all.filter((p) => p.fallen));
  drawWet(draw, sink, all.filter((p) => !p.fallen));
  drawMarksOnTheLand(draw, sink);
  drawHamlets(draw, sink);
}

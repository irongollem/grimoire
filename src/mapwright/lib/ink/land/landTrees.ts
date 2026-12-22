/*
 * The woods of a land (#1456, story 10, design 12 frames 07 and 10): trees massed where `grid.cover` says wood, fir
 * or jungle, in clumps that follow the cover and the zoom. A tree is a spot of the same kind of lattice as a mountain
 * (`landStampKit.ts`), keyed by metres: at the whole land a clump is a handful of small crowns, zoomed in the finer
 * levels fill between them, and no crown ever moves. The crowns are laid in rows from far to near, a row to a few ops, so
 * thousands cost a few hundred: the colour of a crown goes to the wash, the lines and the knock-out of what is behind
 * go to the ink, so the ink is the same under every paint.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { charOf } from "@/mapwright/lib/ink/land/landHarmDraw";
import { clearedByRegion } from "@/mapwright/lib/ink/land/landFarmland";
import { CANVAS_UNIT, clearingOf, fieldOf, spotsOf, tierAt, type LevelRule, type Spot } from "@/mapwright/lib/ink/land/landStampKit";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import { graded, greened } from "@/mapwright/lib/ink/moods";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import { mix } from "@/mapwright/lib/ink/palette";
import type { OpSink, Rgb } from "@/mapwright/lib/ink/types";
import type { Seed } from "@/mapwright/public/types";
import { DETAIL_WIDTH } from "@/mapwright/lib/land/detailParams";
import { landAt } from "@/mapwright/lib/land/eras";
import { lerp, smoothstep } from "@/mapwright/lib/town/params";
import { direction } from "@/mapwright/lib/trig";

const WOOD = stage("ink.land.stamp.wood");
const GLADE = stage("ink.land.stamp.glade");
const LONE = stage("ink.land.stamp.lone");
const LOBE = stage("ink.land.stamp.lobe");

/** The canvas's tree cell is 11.5 of its units (4.6 km). */
const WOOD_RULE: LevelRule = { cell: 11.5 * CANVAS_UNIT, levels: 5, minU: 3.5, fullU: 5.5, outU: 28, deadU: 46 };
/** The canvas's woods were stands of many small trees: the finer level keeps this share of its cells, so a wood is thick and its edge ragged. */
const FINER_TREES = 0.6;
/** Lone trees stand in the open, and only once the view is near (the canvas's lod). */
const LONE_RULE: LevelRule = { cell: 19 * CANVAS_UNIT, levels: 4, minU: 20, fullU: 30, outU: 70, deadU: 120 };
/** Units: no crown is bigger than this on the sheet, however near. */
const MOST_SIZE = 20;
/** Units: a crown narrower than this is not drawn. */
const LEAST_RADIUS = 1;
/** Units of sheet in a row; the crowns of a row are drawn together. */
export const ROW = 6;
/**
 * The crowns of a broad tree, seen from above on a unit circle: five to seven lobes, uneven, with a notch between each
 * pair, as x then y. Made once and stamped, so a wood of thousands costs no more than it did.
 */
export const CROWNS: readonly (readonly number[])[] = Array.from({ length: 12 }, (_, v) => {
  const lobes = 5 + (v % 3);
  const at = (turn: number, reach: number): number[] => {
    const [cos, sin] = direction(turn * 2 * Math.PI);
    return [cos * reach, sin * reach];
  };
  return Array.from({ length: lobes }, (_, i) => {
    const jitter = (k: number): number => rand01(v, LOBE, i, k) - 0.5;
    const from = (i + 0.3 * jitter(0)) / lobes;
    const span = 1 / lobes;
    const out = 1.04 + 0.16 * jitter(1);
    return [...at(from, 0.78), ...at(from + 0.24 * span, out), ...at(from + 0.7 * span, out + 0.08 * jitter(2))];
  }).flat();
});

/** Metres: a glade's lattice cell. A region keeps its woods to stands, and between them the ground lies open. */
const GLADE_CELL = 13_000;
/** The share of a wood's ground the glades take at a region window, at their most. */
const GLADES = 0.5;
/** Widths (metres) where the glades begin to open, and where the region's drawing is all there. */
export const GLADES_FROM = 320_000;
export const GLADES_FULL = DETAIL_WIDTH;

/** Smooth value noise 0..1 on a lattice of `GLADE_CELL` metres: where it is low the wood opens into a glade. */
export function gladeNoise(seed: Seed, x: number, y: number): number {
  const gx = x / GLADE_CELL;
  const gy = y / GLADE_CELL;
  const cx = Math.floor(gx);
  const cy = Math.floor(gy);
  const fx = smoothstep(0, 1, gx - cx);
  const fy = smoothstep(0, 1, gy - cy);
  const at = (i: number, j: number): number => rand01(seed, GLADE, i, j, 0);
  return lerp(lerp(at(cx, cy), at(cx + 1, cy), fx), lerp(at(cx, cy + 1), at(cx + 1, cy + 1), fx), fy);
}

/** The noise below which a wood opens, at this view's width: none on the whole land, the most from the region's window down. */
export const gladeLine = (width: number): number => GLADES * (1 - smoothstep(GLADES_FULL, GLADES_FROM, width));

type Kind = "broad" | "fir" | "jungle";

export interface Tree {
  x: number;
  y: number;
  z: number;
  kind: Kind;
  hot: boolean;
  lone: boolean;
  h1: number;
  h2: number;
  mx: number;
  my: number;
  /** Fire took it: a black stake with no crown, or a trunk lying where it fell. */
  burnt?: boolean;
  down?: boolean;
  /** Flood water stands round it: drawn over the water (`drawSunkWoods`), not with the dry woods. */
  sunk?: boolean;
}

export interface TreeRow {
  row: number;
  trees: Tree[];
}

/** Greener and a step darker than the meadow's wash, so a wood reads as a wood under every light. */
const CROWN: Record<Kind, readonly [Rgb, Rgb]> = {
  broad: [
    [134, 166, 92],
    [118, 152, 82],
  ],
  fir: [
    [104, 140, 90],
    [92, 128, 80],
  ],
  jungle: [
    [82, 142, 78],
    [72, 130, 68],
  ],
};
const HOT_BROAD: readonly [Rgb, Rgb] = [
  [108, 162, 92],
  [96, 150, 82],
];

function kindOf(cover: number, biome: number, warmth: number, ridge: number): Kind {
  if (cover === 3 || biome === 7) return "jungle";
  return cover === 2 || warmth < 0.4 || ridge > 0.14 ? "fir" : "broad";
}

const placed = new WeakMap<LandDraw, TreeRow[]>();

/** Every crown the view shows, in rows far to near. */
export function placeTrees(draw: LandDraw): TreeRow[] {
  const held = placed.get(draw);
  if (held) return held;
  const { sheet } = draw;
  const field = fieldOf(draw);
  const era = landAt(draw.model, draw.growth);
  const clearedBase = clearingOf(era.settlements, (s) => tierAt(s, draw.growth));
  const clearedRegion = clearedByRegion(draw);
  const cleared = (x: number, y: number): boolean => clearedBase(x, y) || clearedRegion(x, y);
  const trees: Tree[] = [];
  const margin = 40 / sheet.k;
  const glade = gladeLine(draw.view.width);
  for (const spot of spotsOf(draw, WOOD_RULE, WOOD, margin)) {
    if (!field.at(spot.x, spot.y) || field.height() <= 0) continue;
    const cover = field.cover();
    if (cover === 0 || cleared(spot.x, spot.y)) continue;
    if (glade > 0 && gladeNoise(sheet.seed, spot.x, spot.y) < glade) continue;
    if (spot.level > 0 && spot.pick >= FINER_TREES) continue;
    const z = Math.min(spot.u, MOST_SIZE) * (0.42 + 0.2 * spot.h1) * spot.grow;
    if (z * 0.85 < LEAST_RADIUS) continue;
    const kind = kindOf(cover, field.biome(), field.warmth(), field.ridge());
    trees.push(tree(draw, spot, z, kind, field.warmth() > 0.68, false));
  }
  for (const spot of spotsOf(draw, LONE_RULE, LONE, margin)) {
    if (spot.h1 > 0.22 || !field.at(spot.x, spot.y) || field.height() <= 0 || field.cover() !== 0) continue;
    if (field.warmth() < 0.2 || field.biome() === 5 || field.ridge() > 0.18 || cleared(spot.x, spot.y)) continue;
    trees.push(tree(draw, spot, (1.5 + spot.h2 * 0.9) * spot.grow, "broad", field.warmth() > 0.68, true));
  }
  const stood = harmed(draw, trees);
  stood.sort((a, b) => a.y - b.y);
  const rows: TreeRow[] = [];
  for (const t of stood) {
    const row = Math.floor(t.y / ROW);
    const last = rows[rows.length - 1];
    if (last && last.row === row) last.trees.push(t);
    else rows.push({ row, trees: [t] });
  }
  placed.set(draw, rows);
  return rows;
}

/** Of a burn long gone by, the share of its trees that have come back, small. */
const REGROWN = 0.45;

/** Water deeper than this share of the flood's level leaves no crown above it. */
const DROWNED_DEEP = 0.75;

/**
 * The trees as fire or flood left them: stakes where it burned; in flood water the shallow woods stand in it, fewer
 * of them, and none where it is deep.
 */
function harmed(draw: LandDraw, trees: Tree[]): Tree[] {
  const { harm } = draw;
  if (!harm) return trees;
  if (harm.cause === "flood") {
    return trees.flatMap((t) => {
      const depth = harm.depth(t.mx, t.my);
      if (depth <= 0) return [t];
      return depth < DROWNED_DEEP * harm.level && t.h2 < 0.55 ? [{ ...t, sunk: true }] : [];
    });
  }
  return trees.map((t) => {
    if (!harm.burned(t.mx, t.my)) return t;
    if (harm.decline === "abandoned" && t.h2 < REGROWN) return { ...t, z: t.z * 0.65 };
    // Some have fallen since: the ash shows between those that stand.
    return { ...t, burnt: true, down: harm.decline !== "waning" && t.h1 > 0.7 };
  });
}

/** A burned trunk with two bare limbs, leaning a little its own way. */
function stake(draw: LandDraw, t: Tree): void {
  const { x, y, z } = t;
  const lean = (t.h1 - 0.5) * z * 0.7;
  const top = y - z * (1.5 + 0.8 * t.h2);
  const key = keyAt(t.mx, t.my, 80);
  const rgb = charOf(draw);
  if (t.down) {
    draw.pen.line([x - z * 0.7, y + lean, x + z * 0.8, y + z * 0.3], false, { id: "stake:fallen", weight: 0, rgb, alpha: 0.75, key });
    return;
  }
  draw.pen.line([x, y + z * 0.4, x + lean, top], false, { id: "stake", weight: t.h1 < 0.3 ? 1 : 0, rgb, alpha: 0.9, key });
  const fork = y - z * 0.6;
  draw.pen.line([x + lean * 0.5, fork, x + lean * 0.5 - z * 0.55, fork - z * 0.6], false, { id: "stake:limb", weight: 0, rgb, alpha: 0.85, key: key + 1 });
  if (t.h2 < 0.6) draw.pen.line([x + lean * 0.8, fork - z * 0.35, x + lean * 0.8 + z * 0.5, fork - z * 0.85], false, { id: "stake:limb", weight: 0, rgb, alpha: 0.85, key: key + 2 });
}

function tree(draw: LandDraw, spot: Spot, z: number, kind: Kind, hot: boolean, lone: boolean): Tree {
  return { x: draw.sheet.x(spot.x), y: draw.sheet.y(spot.y), z, kind, hot, lone, h1: spot.h1, h2: spot.h2, mx: spot.x, my: spot.y };
}

/** The colour of a crown: its kind's, the season's greens, the light. A fir keeps most of its green through a winter. */
function crownRgb(draw: LandDraw, t: Tree): Rgb {
  const base = t.hot && t.kind === "broad" ? HOT_BROAD : CROWN[t.kind];
  const rgb = base[t.h2 < 0.5 ? 0 : 1];
  const { season, light } = draw.mood.mood;
  const seasoned = greened(season, rgb);
  return graded(light, t.kind === "fir" ? mix(rgb, seasoned, 0.3) : seasoned);
}

/** A crown's silhouette (what is washed and what knocks out the ink behind), its outline to draw, and its trunk. */
function crownShape(draw: LandDraw, t: Tree): { fill: number[]; outline: number[]; trunk: number[] | null } {
  const { x, y, z } = t;
  const elevation = draw.hand.projection === "elevation";
  if (t.kind === "fir") {
    const top = y - z * (elevation ? 2.5 : 2.1);
    const fill = [x, top, x + z * 0.72, y, x - z * 0.72, y];
    return { fill, outline: [...fill, x, top], trunk: [x, y, x, y + z * 0.5] };
  }
  const flat = draw.hand.tree === "disc";
  const r = z * (flat ? 0.85 : t.kind === "jungle" ? 1 : 0.88);
  const cy = flat ? y : y - z * (elevation ? 1.15 : 0.95);
  const unit = CROWNS[Math.floor(t.h1 * CROWNS.length)];
  const points = unit.length / 2;
  const fill = unit.map((v, i) => (i % 2 === 0 ? x : cy) + v * r);
  if (flat) return { fill, outline: [...fill, fill[0], fill[1]], trunk: null };
  // The line leaves the crown's lower left open, where the canvas's arc left it.
  const start = Math.floor(t.h2 * points);
  const outline: number[] = [];
  for (let n = 0; n <= points - 4; n++) {
    const i = (start + n) % points;
    outline.push(fill[2 * i], fill[2 * i + 1]);
  }
  const trunk = t.kind === "jungle" ? null : [x, cy + r * 0.8, x + z * 0.08, y + z * 0.7];
  return { fill, outline, trunk };
}

/** One row's crowns: their wash by colour, the ink they knock out, then their lines. */
export function drawTreeRow(draw: LandDraw, sink: OpSink, row: TreeRow): void {
  const { pen, paint, mood, quality } = draw;
  const washes = new Map<string, { rgb: Rgb; polys: number[][] }>();
  const knock: number[][] = [];
  for (const t of row.trees) {
    if (t.sunk) continue;
    if (t.burnt) {
      stake(draw, t);
      continue;
    }
    const shape = crownShape(draw, t);
    knock.push(shape.fill);
    if (paint.fills === "colour") {
      const rgb = crownRgb(draw, t);
      const id = `${rgb[0]},${rgb[1]},${rgb[2]}`;
      const held = washes.get(id) ?? { rgb, polys: [] };
      held.polys.push(shape.fill);
      washes.set(id, held);
    }
    const key = keyAt(t.mx, t.my, 80);
    const alpha = t.lone ? 0.7 : 0.85;
    pen.line(shape.outline, false, { id: "tree", weight: 0, rgb: mood.greenInk, alpha, key });
    if (shape.trunk && quality !== "draft" && !t.lone) pen.line(shape.trunk, false, { id: "tree:trunk", weight: 0, rgb: mood.greenInk, alpha, key: key + 1 });
  }
  draw.brush.flush(sink);
  for (const { rgb, polys } of washes.values()) sink.push("wash", { t: "fill", shape: shapeOf(polys, true), rgb, alpha: paint.id === "watercolour" ? 0.88 : 1 });
  sink.push("ink", { t: "fill", shape: shapeOf(knock, true), rgb: mood.greenInk, alpha: 1, erase: true });
  pen.flush(sink, "ink");
}

/** The thin wash under a wood, so it reads as a mass before any crown does: one path, so overlaps do not deepen it. */
export function woodMass(draw: LandDraw, sink: OpSink): void {
  if (draw.paint.fills !== "colour") return;
  const rows = placeTrees(draw);
  const discs: number[] = [];
  for (const { trees } of rows) for (const t of trees) if (!t.lone && !t.burnt && !t.sunk) discs.push(t.x, t.y, Math.min(t.z, MOST_SIZE * 0.62) * 2.3);
  if (discs.length === 0) return;
  const { season, light } = draw.mood.mood;
  sink.push("wash", { t: "discs", xyr: Float32Array.from(discs), rgb: graded(light, greened(season, [108, 146, 82])), alpha: 0.22 });
}

/** The upper half of a round crown, left to right, as directions. */
const DOME = Array.from({ length: 7 }, (_, i) => direction(Math.PI + (i / 6) * Math.PI));

/** Woods standing in the flood: the top of each crown (a fir's point) over its own short water line. */
export function drawSunkWoods(draw: LandDraw, sink: OpSink): void {
  if (draw.harm?.cause !== "flood") return;
  const { pen, paint, mood } = draw;
  const washes = new Map<string, { rgb: Rgb; polys: number[][] }>();
  const knock: number[][] = [];
  for (const row of placeTrees(draw)) {
    for (const t of row.trees) {
      if (!t.sunk) continue;
      const r = t.z * 0.95;
      const { x, y } = t;
      const top = t.kind === "fir" ? [x - r * 0.72, y, x, y - r * 1.5, x + r * 0.72, y] : DOME.flatMap(([c, s]) => [x + c * r, y + s * r]);
      knock.push(top);
      if (paint.fills === "colour") {
        const rgb = crownRgb(draw, t);
        const id = `${rgb[0]},${rgb[1]},${rgb[2]}`;
        const held = washes.get(id) ?? { rgb, polys: [] };
        held.polys.push(top);
        washes.set(id, held);
      }
      const key = keyAt(t.mx, t.my, 82);
      pen.line(top, false, { id: "tree:sunk", weight: 0, rgb: mood.greenInk, alpha: 0.9, key });
      pen.line([x - r * 1.5, y + 0.6, x - r * 0.5, y, x + r * 0.5, y + 0.9, x + r * 1.5, y + 0.2], false, { id: "flood:foot", weight: 0, rgb: mood.waterInk, alpha: 0.85, key: key + 1 });
    }
  }
  sink.push("ink", { t: "fill", shape: shapeOf(knock, true), rgb: mood.greenInk, alpha: 1, erase: true });
  for (const { rgb, polys } of washes.values()) sink.push("wash", { t: "fill", shape: shapeOf(polys, true), rgb, alpha: 0.9 });
  pen.flush(sink, "ink");
}

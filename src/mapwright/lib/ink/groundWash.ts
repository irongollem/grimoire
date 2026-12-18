/*
 * Everything soft under and over the drawing (#1456): the meadow wash that wears to bare earth where the town
 * has spread, water blooms, granulation, the river's colour running into its banks, the paper with its stains
 * and grain, and the ragged edge where the sheet fades out. The raster images are a fixed number of cells for
 * a sheet size, so a city costs what a hamlet does. Colour noise is keyed by metres, so it stays on the map as
 * the view grows; what belongs to the sheet itself (fade, stains, foxing, grain) is keyed by sheet units.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import type { MoodSpec } from "@/mapwright/lib/ink/moods";
import { valueNoise2 } from "@/mapwright/lib/ink/inkNoise";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { PaintSpec } from "@/mapwright/lib/ink/paints";
import { mix } from "@/mapwright/lib/ink/palette";
import type { OpSink, RasterImage, Rgb, Sheet } from "@/mapwright/lib/ink/types";
import { clamp, smoothstep } from "@/mapwright/lib/town/params";
import { exp } from "@/mapwright/lib/transcendental";
import type { Grid, TownModel, WaterBody } from "@/mapwright/public/town";
import type { Point, Seed } from "@/mapwright/public/types";

/** Sheet units per raster cell. */
const CELL = 6;
const TILE = 256;

const TONE = stage("ink.ground.tone");
const WANDER = stage("ink.ground.wander");
const GRIT = stage("ink.ground.grit");
const THIN = stage("ink.ground.thin");
const FADE = stage("ink.fade");
const BLOOM = stage("ink.bloom");
const STAIN = stage("ink.stain");
const FOX = stage("ink.fox");
const GRAIN = stage("ink.grain");
const GRANULE = stage("ink.granule");

/** Metres over which the greening by water falls to 1/e. */
const WATER_REACH = 85;

const FADE_DEPTH = 0.11;
const FADE_WANDER = 0.09;
/** Units within which the paper always closes over, however the noise falls. */
const FADE_LIP = 14;

/** `depth` is how far in from the edge, wandering; `cover` is how much paper lies over the drawing there. */
function fadeAt(sheet: Sheet, x: number, y: number): { depth: number; cover: number; fade: number } {
  const short = Math.min(sheet.width, sheet.height);
  const fade = short * FADE_DEPTH;
  const edge = Math.min(x, y, sheet.width - x, sheet.height - y);
  const noise =
    valueNoise2(sheet.seed, FADE, x / 180, y / 180) * 0.67 + valueNoise2(sheet.seed, FADE, x / 60, y / 60) * 0.33;
  const depth = edge + (noise - 0.5) * short * FADE_WANDER;
  const cover = 1 - smoothstep(0, fade, depth) * smoothstep(CELL / 2, FADE_LIP, edge);
  return { depth, cover, fade };
}

function raster(sheet: Sheet, paint: (x: number, y: number, at: number) => void): { cols: number; rows: number } {
  const cols = Math.round(sheet.width / CELL);
  const rows = Math.round(sheet.height / CELL);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      paint(((c + 0.5) * sheet.width) / cols, ((r + 0.5) * sheet.height) / rows, r * cols + c);
    }
  }
  return { cols, rows };
}

function sample(grid: Grid, x: number, y: number): number {
  const gx = clamp((x - grid.x0) / grid.step, 0, grid.cols - 1);
  const gy = clamp((y - grid.y0) / grid.step, 0, grid.rows - 1);
  const c = Math.min(Math.floor(gx), grid.cols - 2);
  const r = Math.min(Math.floor(gy), grid.rows - 2);
  const fx = gx - c;
  const fy = gy - r;
  const at = r * grid.cols + c;
  const top = grid.values[at] * (1 - fx) + grid.values[at + 1] * fx;
  const bottom = grid.values[at + grid.cols] * (1 - fx) + grid.values[at + grid.cols + 1] * fx;
  return top * (1 - fy) + bottom * fy;
}

function waterLines(body: WaterBody): Point[][] {
  return body.course ? [body.course.points] : body.banks;
}

/** Metres from each cell to the nearest water, only as far as the greening reaches. */
function waterDistance(water: readonly WaterBody[], sheet: Sheet, cols: number, rows: number): Float32Array {
  const far = WATER_REACH * 3;
  const out = new Float32Array(cols * rows).fill(far);
  const cw = sheet.width / cols;
  const ch = sheet.height / rows;
  for (const body of water) {
    for (const line of waterLines(body)) {
      for (let i = 0; i + 1 < line.length; i += 1) {
        const ax = sheet.x(line[i][0]);
        const ay = sheet.y(line[i][1]);
        const dx = sheet.x(line[i + 1][0]) - ax;
        const dy = sheet.y(line[i + 1][1]) - ay;
        const length2 = dx * dx + dy * dy;
        const pad = sheet.len(far);
        const c0 = Math.max(0, Math.floor((Math.min(ax, ax + dx) - pad) / cw));
        const c1 = Math.min(cols - 1, Math.floor((Math.max(ax, ax + dx) + pad) / cw));
        const r0 = Math.max(0, Math.floor((Math.min(ay, ay + dy) - pad) / ch));
        const r1 = Math.min(rows - 1, Math.floor((Math.max(ay, ay + dy) + pad) / ch));
        for (let r = r0; r <= r1; r += 1) {
          for (let c = c0; c <= c1; c += 1) {
            const px = (c + 0.5) * cw - ax;
            const py = (r + 0.5) * ch - ay;
            const u = length2 > 0 ? clamp((px * dx + py * dy) / length2, 0, 1) : 0;
            const ex = px - u * dx;
            const ey = py - u * dy;
            const metres = Math.sqrt(ex * ex + ey * ey) / sheet.k;
            if (metres < out[r * cols + c]) out[r * cols + c] = metres;
          }
        }
      }
    }
  }
  return out;
}

/** The ground's colour wash, to be stretched over the sheet; null for a paint without one. */
export function groundWash(town: TownModel, t: number, sheet: Sheet, paint: PaintSpec, mood: MoodSpec): RasterImage | null {
  if (!paint.ground) return null;
  const { reach, height, cover } = town.ground;
  const cols = Math.round(sheet.width / CELL);
  const rows = Math.round(sheet.height / CELL);
  const water = waterDistance(town.water, sheet, cols, rows);
  const rgba = new Uint8ClampedArray(cols * rows * 4);
  const seed = sheet.seed;
  const [broad, fine] = paint.variance;
  const { lush, waterside } = mood.ground;
  const earth = mood.pigment("earth");

  raster(sheet, (x, y, at) => {
    const mx = sheet.view.cx + (x - sheet.width / 2) / sheet.k;
    const my = sheet.view.cy + (y - sheet.height / 2) / sheet.k;
    let tone = mix(mood.pigment("straw"), lush, valueNoise2(seed, TONE, mx / 240, my / 240) * 1.3 - 0.15);
    tone = mix(tone, waterside, exp(-water[at] / WATER_REACH) * 0.7);
    tone = mix(tone, lush, sample(cover, mx, my) * 0.6);
    const worn = 1 - smoothstep(t - 0.12, t + 0.06, sample(reach, mx, my));
    tone = mix(tone, earth, worn * 0.85);
    // Snow lies thinner where the town has trodden it, so the streets stay legible as darker lines.
    if (mood.snow > 0) tone = mix(tone, mood.snowTone, mood.snow * (1 - worn * 0.6));

    // Light from the north west: ground rising to the south east faces it.
    const step = height.step / 2;
    const east = sample(height, mx + step, my) - sample(height, mx - step, my);
    const south = sample(height, mx, my + step) - sample(height, mx, my - step);
    const light = 1 + clamp((east + south) / (height.step * 0.2), -1, 1) * 0.06;

    const wander =
      broad === 0 && fine === 0
        ? 0
        : (valueNoise2(seed, WANDER, mx / 45, my / 45) - 0.5) * broad +
          (valueNoise2(seed, GRIT, mx / 14, my / 14) - 0.5) * fine;
    const alpha = 0.56 + (valueNoise2(seed, THIN, mx / 30, my / 30) - 0.5) * paint.alphaNoise;

    rgba[4 * at] = tone[0] * light - wander;
    rgba[4 * at + 1] = tone[1] * light - wander;
    rgba[4 * at + 2] = tone[2] * light - wander * 0.9;
    rgba[4 * at + 3] = alpha * (1 - fadeAt(sheet, x, y).cover) * 255;
  });
  return { cols, rows, rgba };
}

/** The sheet's edge, to be stretched over the drawing: paper, ragged, burnt brown in the hands that do. */
export function fadeMask(sheet: Sheet, mood: MoodSpec): RasterImage {
  const { hand } = mood;
  const cols = Math.round(sheet.width / CELL);
  const rows = Math.round(sheet.height / CELL);
  const rgba = new Uint8ClampedArray(cols * rows * 4);
  raster(sheet, (x, y, at) => {
    const { depth, cover, fade } = fadeAt(sheet, x, y);
    const burn = hand.paper.edgeBurn * (1 - smoothstep(0, fade * 0.45, depth));
    const [r, g, b] = mix(hand.paperRgb, mood.ground.burn, burn);
    rgba.set([r, g, b, cover * 255], 4 * at);
  });
  return { cols, rows, rgba };
}

function tile(tone: Rgb, alphaAt: (x: number, y: number) => number): RasterImage {
  const rgba = new Uint8ClampedArray(TILE * TILE * 4);
  for (let y = 0; y < TILE; y += 1) {
    for (let x = 0; x < TILE; x += 1) rgba.set([...tone, alphaAt(x, y)], 4 * (y * TILE + x));
  }
  return { cols: TILE, rows: TILE, rgba };
}

/** Faint tooth of the paper, with a fleck here and there. */
export function grainTile(seed: Seed, mood: MoodSpec): RasterImage {
  return tile(mood.ground.grain, (x, y) => rand01(seed, GRAIN, x, y) * 14 + (rand01(seed, GRAIN, x >> 2, y >> 1, 1) > 0.93 ? 10 : 0));
}

/** Pigment settling into the paper's hollows: mostly nothing, then clumps. */
export function granulationTile(seed: Seed, mood: MoodSpec): RasterImage {
  return tile(mood.ground.granule, (x, y) => {
    const v = rand01(seed, GRANULE, x >> 1, y >> 1) * 0.6 + rand01(seed, GRANULE, x, y, 1) * 0.4;
    return v > 0.64 ? (v - 0.64) * 120 : 0;
  });
}

/** A bloom's outline: points round it, and how many of them one swell of the edge spans. */
const RIM = 48;
const SWELL = 6;
/** Cosine and sine of one RIM-th of a turn. */
const TURN_COS = 0.9914448613738104;
const TURN_SIN = 0.13052619222005157;

/** Water creeping into a drying wash leaves a scalloped edge: swells, with a fine crinkle on them. */
function bloomRim(x: number, y: number, r: number, roll: (extra: number) => number): number[] {
  const rim: number[] = [];
  const swells = RIM / SWELL;
  let ux = 1;
  let uy = 0;
  for (let i = 0; i < RIM; i += 1) {
    const from = Math.floor(i / SWELL);
    const f = smoothstep(0, 1, (i % SWELL) / SWELL);
    const swell = roll(8 + from) * (1 - f) + roll(8 + ((from + 1) % swells)) * f;
    const reach = r * (0.62 + 0.55 * swell + 0.14 * roll(16 + i));
    rim.push(x + ux * reach, y + uy * reach);
    [ux, uy] = [ux * TURN_COS - uy * TURN_SIN, ux * TURN_SIN + uy * TURN_COS];
  }
  return rim;
}

/** One bloom to a cell of a lattice on the map, the cell doubling as the view widens so there are never more. */
function blooms(sink: OpSink, sheet: Sheet, paper: Rgb, edge: Rgb, most: number): void {
  const wide = sheet.width / sheet.k;
  const tall = sheet.height / sheet.k;
  const left = sheet.view.cx - wide / 2;
  const top = sheet.view.cy - tall / 2;
  let cell = 16;
  let octave = 0;
  while ((Math.ceil(wide / cell) + 1) * (Math.ceil(tall / cell) + 1) > most * 1.5) {
    cell *= 2;
    octave += 1;
  }
  let laid = 0;
  for (let iy = Math.floor(top / cell); iy * cell < top + tall; iy += 1) {
    for (let ix = Math.floor(left / cell); ix * cell < left + wide; ix += 1) {
      if (laid === most) return;
      const roll = (extra: number) => rand01(sheet.seed, BLOOM, ix, iy, octave * 64 + extra);
      const r = sheet.len(cell * (0.3 + 0.45 * roll(2)));
      const x = sheet.x((ix + roll(0)) * cell);
      const y = sheet.y((iy + roll(1)) * cell);
      const shape = shapeOf([bloomRim(x, y, r, roll)], true);
      sink.push("ground", {
        t: "radial",
        x,
        y,
        r0: r * 0.1,
        r1: r * 0.8,
        stops: [
          [0, paper, 0.32],
          [1, paper, 0],
        ],
      });
      sink.push("ground", { t: "fill", shape, rgb: paper, alpha: 0.1 });
      sink.push("ground", { t: "stroke", shape, rgb: edge, alpha: 0.09, width: 2.2, cap: "round", join: "round" });
      laid += 1;
    }
  }
}

/** Lava lights what is round it, in every paint: wide faint bands along its course or shore, widest first. */
function lavaGlow(sink: OpSink, town: TownModel, sheet: Sheet, mood: MoodSpec): void {
  const { glow } = mood;
  if (!glow) return;
  for (const body of town.water) {
    const course = body.course;
    const river = body.kind === "river" && course && course.points.length >= 2;
    const lines = river ? [course.points] : body.banks;
    const own = river ? (2 * course.halfWidth.reduce((sum, half) => sum + half, 0)) / course.halfWidth.length : 0;
    for (const line of lines) {
      if (line.length < 2) continue;
      const shape = shapeOf([sheet.ring(line, 0)], !river && line.length > 2);
      for (const band of glow.bands) {
        sink.push("ground", {
          t: "stroke",
          shape,
          rgb: glow.rgb,
          alpha: band.alpha,
          width: sheet.len(own + 2 * band.reach),
          cap: "round",
          join: "round",
        });
      }
    }
  }
}

/** The "ground" layer. The caller supplies the images `groundWash` and `granulationTile` make. */
export function groundOps(sink: OpSink, town: TownModel, sheet: Sheet, mood: MoodSpec, paint: PaintSpec): void {
  if (!paint.ground) {
    lavaGlow(sink, town, sheet, mood);
    return;
  }
  sink.push("ground", { t: "image", image: "ground", tile: false, alpha: 1 });
  if (paint.blooms > 0) blooms(sink, sheet, mood.hand.paperRgb, mood.ground.bloomEdge, paint.blooms);
  if (paint.granulation) sink.push("ground", { t: "image", image: "granulation", tile: true, alpha: 1 });
  for (const body of town.water) {
    const course = body.course;
    if (body.kind !== "river" || !course || course.points.length < 2) continue;
    const width = (2 * course.halfWidth.reduce((sum, half) => sum + half, 0)) / course.halfWidth.length;
    const shape = shapeOf([sheet.ring(course.points, 0)], false);
    for (const bleed of paint.bleed) {
      sink.push("ground", {
        t: "stroke",
        shape,
        rgb: mood.ground.bleed,
        alpha: bleed.alpha,
        width: sheet.len(width * bleed.width),
        cap: "round",
        join: "round",
      });
    }
  }
  lavaGlow(sink, town, sheet, mood);
}

/** The sheet itself: its colour and stains below, the faded edge, then grain and foxing over everything. */
export function paperOps(sink: OpSink, sheet: Sheet, mood: MoodSpec): void {
  const { width, height, seed } = sheet;
  const { hand } = mood;
  const stainTone = mood.ground.stain;
  sink.push("paper", {
    t: "fill",
    shape: shapeOf([[0, 0, width, 0, width, height, 0, height]], true),
    rgb: hand.paperRgb,
    alpha: 1,
  });
  const { stains, foxing } = hand.paper;
  for (let i = 0; i < 16 * stains; i += 1) {
    const roll = (extra: number) => rand01(seed, STAIN, i, 0, extra);
    sink.push("paper", {
      t: "radial",
      x: roll(0) * width,
      y: roll(1) * height,
      r0: 0,
      r1: (0.12 + 0.3 * roll(2)) * width,
      stops: [
        [0, stainTone, 0.05 + 0.06 * roll(3)],
        [0.7, stainTone, 0.03],
        [1, stainTone, 0],
      ],
    });
  }
  sink.push("fade", { t: "image", image: "fade", tile: false, alpha: 1 });
  sink.push("overlay", { t: "image", image: "grain", tile: true, alpha: 1 });
  if (foxing > 0) {
    const xyr = new Float32Array(foxing * 3);
    for (let i = 0; i < foxing; i += 1) {
      const roll = (extra: number) => rand01(seed, FOX, i, 0, extra);
      xyr.set([roll(0) * width, roll(1) * height, 0.4 + 1.5 * roll(2) * roll(3)], 3 * i);
    }
    sink.push("overlay", { t: "discs", xyr, rgb: stainTone, alpha: 0.3 });
  }
}

/*
 * The land's colour as one raster over the sheet (#1456, story 10, design 12 frame 07): the ground of every biome,
 * the sea paler the further it lies from the shore, the pigment that gathers just inside a coast, the pools and
 * blooms of a wet wash, and each realm's colour along its border and shore. It is laid as `images.ground`, the way a
 * town's meadow is, and read from the grid's fields at any lod, so a zoomed window is the same picture finer.
 * Colour noise is keyed by metres, so a pan or a zoom leaves the pools where they were.
 */
import { stage } from "@/mapwright/lib/hash";
import { valueNoise2 } from "@/mapwright/lib/ink/inkNoise";
import { graded, type MoodSpec } from "@/mapwright/lib/ink/moods";
import { landAlpha, landTone } from "@/mapwright/lib/ink/land/landColour";
import type { PaintSpec } from "@/mapwright/lib/ink/paints";
import type { RasterImage, Rgb, Sheet } from "@/mapwright/lib/ink/types";
import { BASE_LOD } from "@/mapwright/lib/land/params";
import { exp, pow } from "@/mapwright/lib/transcendental";
import type { LandGrid, Zoning } from "@/mapwright/public/land";

/** Sheet units per raster cell. A land's coast is then one cell sharp; the pen draws the line over it. */
export const LAND_CELL = 2;

const BROAD = stage("ink.land.broad");
const FINE = stage("ink.land.fine");
const GRIT = stage("ink.land.grit");
const THIN = stage("ink.land.thin");
const SEA_A = stage("ink.land.sea.a");
const SEA_B = stage("ink.land.sea.b");
const ZONE = stage("ink.land.zone");
const BLOOM = stage("ink.land.bloom");

/** Metres per wavelength of the noises: pools of a few days' ride, and grain a little finer. */
const BROAD_WAVE = 22_000;
const FINE_WAVE = 6_000;
/** A finer grain still, laid only where a pixel is under this many metres: it is the tooth a zoomed wash shows. */
const GRIT_WAVE = 1_400;
const GRIT_BELOW = 600;
const THIN_WAVE = 14_000;
const SEA_WAVE = 26_000;
const SEA_FINE_WAVE = 7_000;
const ZONE_WAVE = 12_000;
const BLOOM_WAVE = 70_000;

/** Where a bloom's pale heart ends and its dried edge lies, as a level of the bloom noise. */
const BLOOM_AT = 0.64;

const SEA: Rgb = [128, 170, 178];
/** A realm's colour along its border, by index. */
export const ZONE_TONES: readonly Rgb[] = [
  [188, 92, 80],
  [196, 150, 56],
  [78, 136, 140],
  [140, 108, 150],
  // The fifth realm: a lichen green, as muted as the four before it.
  [118, 140, 88],
  // A realm that is gone, in the years it lived: a slate blue, unlike any of today's five.
  [92, 112, 156],
];
/** How far in from a border or shore (base cells) a realm's colour reaches. */
const ZONE_REACH = 7.5;

/** The exponent table of the sea's fade and of the zone's falloff: 256 steps over their ranges. */
const TABLE = 256;
const SEA_REACH = 40;
const seaFade = Float32Array.from({ length: TABLE + 1 }, (_, i) => {
  const cells = (i / TABLE) * SEA_REACH;
  return exp(-cells / 7);
});
const zoneFall = Float32Array.from({ length: TABLE + 1 }, (_, i) => pow(i / TABLE, 1.4));

export interface LandWashInput {
  /** Sheet units per raster cell; a draft takes a coarser one. */
  cell?: number;
  /** The fields the picture is made from: the base grid, or a finer window over the view. */
  grid: LandGrid;
  /** The base grid: the lattice `realm` and `edge` are read on. */
  base: LandGrid;
  /** Who holds each base node that year, and the cells to the nearest shore or border of it (`lib/land/eras.ts`). */
  realm: Int8Array;
  edge: Float32Array;
  /** The zone tone of a realm, by id. */
  tone: (id: number) => number;
  /** The year drawn has other holders than today's (`looksBack`). */
  past?: boolean;
  /** Realm ids that exist at the year being drawn. */
  realms: ReadonlySet<number>;
  zoning: Zoning;
  sheet: Sheet;
  paint: PaintSpec;
  mood: MoodSpec;
}

interface Nodes {
  rgb: Float32Array;
  alpha: Float32Array;
  done: Uint8Array;
}

function tonesOf(grid: LandGrid, mood: MoodSpec): { at(i: number): void; nodes: Nodes } {
  const size = grid.cols * grid.rows;
  const nodes: Nodes = { rgb: new Float32Array(size * 3), alpha: new Float32Array(size), done: new Uint8Array(size) };
  return {
    nodes,
    at(i) {
      if (nodes.done[i]) return;
      nodes.done[i] = 1;
      const tone = landTone(
        { warmth: grid.warmth[i], wetness: grid.wetness[i], ridge: grid.ridge[i], biome: grid.biome[i] },
        mood,
      );
      nodes.rgb[3 * i] = tone[0];
      nodes.rgb[3 * i + 1] = tone[1];
      nodes.rgb[3 * i + 2] = tone[2];
      nodes.alpha[i] = landAlpha(grid.warmth[i]);
    },
  };
}

/** The sea's colour: the day's blue-grey, or what the mood's water is. */
function seaTone(mood: MoodSpec): Rgb {
  const { light, water } = mood.mood;
  return water === "water" ? graded(light, SEA) : mood.pigment("water");
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** The ground, sea and zoning of a land as one raster, or null for a paint without colour. */
export function landGroundWash(input: LandWashInput): RasterImage | null {
  const { grid, base, realms, zoning, sheet, paint, mood } = input;
  if (!paint.ground) return null;
  const cell = input.cell ?? LAND_CELL;
  const cols = Math.round(sheet.width / cell);
  const rows = Math.round(sheet.height / cell);
  const rgba = new Uint8ClampedArray(cols * rows * 4);
  const seed = sheet.seed;
  const [broad, fine] = paint.variance;
  const wet = paint.alphaNoise > 0;
  const sea = seaTone(mood);
  const rim = paint.rim !== null ? mood.ground.bloomEdge : null;
  const zoned = zoning === "edges" || zoning === "filled" ? zoning : null;
  // In another year the colour is laid a little stronger, so who held what reads at a glance.
  const strength = input.past ? 1.5 : 1;
  const paperRgb = mood.hand.paperRgb;
  const bloomEdge = mood.ground.bloomEdge;
  const { nodes, at: need } = tonesOf(grid, mood);
  const pixelMetres = cell / sheet.k;
  const baseStep = 1 << BASE_LOD;
  const gridCells = grid.step / baseStep;
  const zoneRgb = ZONE_TONES.map((tone) => graded(mood.mood.light, tone));
  // Asked once a realm, not once a pixel.
  const toneOf = new Map([...realms].map((id) => [id, zoneRgb[input.tone(id) % zoneRgb.length]]));

  const lastC = grid.cols - 2;
  const lastR = grid.rows - 2;
  for (let r = 0; r < rows; r++) {
    const y = (r + 0.5) * cell;
    const my = sheet.view.cy + (y - sheet.height / 2) / sheet.k;
    for (let c = 0; c < cols; c++) {
      const x = (c + 0.5) * cell;
      const mx = sheet.view.cx + (x - sheet.width / 2) / sheet.k;
      const at = 4 * (r * cols + c);

      const fx = mx / grid.step - grid.ix0;
      const fy = my / grid.step - grid.iy0;
      const gc = fx < 0 ? 0 : fx > lastC ? lastC : Math.floor(fx);
      const gr = fy < 0 ? 0 : fy > lastR ? lastR : Math.floor(fy);
      const tx = clamp01(fx - gc);
      const ty = clamp01(fy - gr);
      const i00 = gr * grid.cols + gc;
      const i10 = i00 + 1;
      const i01 = i00 + grid.cols;
      const i11 = i01 + 1;
      const w00 = (1 - tx) * (1 - ty);
      const w10 = tx * (1 - ty);
      const w01 = (1 - tx) * ty;
      const w11 = tx * ty;

      const h = grid.height;
      const height = h[i00] * w00 + h[i10] * w10 + h[i01] * w01 + h[i11] * w11;
      const gx = ((h[i10] - h[i00]) * (1 - ty) + (h[i11] - h[i01]) * ty) / grid.step;
      const gy = ((h[i01] - h[i00]) * (1 - tx) + (h[i11] - h[i10]) * tx) / grid.step;
      const slope = Math.sqrt(gx * gx + gy * gy);
      // Pixels from the coast, positive on land: the height over how fast it climbs, in pixels.
      const away = slope > 1e-6 ? height / (slope * pixelMetres) : height > 0 ? 1e3 : -1e3;
      const landness = clamp01(0.5 + away);

      let lr = 0;
      let lg = 0;
      let lb = 0;
      let la = 0;
      if (landness > 0) {
        need(i00);
        need(i10);
        need(i01);
        need(i11);
        const { rgb, alpha } = nodes;
        lr = rgb[3 * i00] * w00 + rgb[3 * i10] * w10 + rgb[3 * i01] * w01 + rgb[3 * i11] * w11;
        lg = rgb[3 * i00 + 1] * w00 + rgb[3 * i10 + 1] * w10 + rgb[3 * i01 + 1] * w01 + rgb[3 * i11 + 1] * w11;
        lb = rgb[3 * i00 + 2] * w00 + rgb[3 * i10 + 2] * w10 + rgb[3 * i01 + 2] * w01 + rgb[3 * i11 + 2] * w11;
        la = alpha[i00] * w00 + alpha[i10] * w10 + alpha[i01] * w01 + alpha[i11] * w11;
        if (broad !== 0 || fine !== 0) {
          const d = (valueNoise2(seed, BROAD, mx / BROAD_WAVE, my / BROAD_WAVE) - 0.5) * broad + (valueNoise2(seed, FINE, mx / FINE_WAVE, my / FINE_WAVE) - 0.5) * fine;
          const grit = pixelMetres < GRIT_BELOW ? (valueNoise2(seed, GRIT, mx / GRIT_WAVE, my / GRIT_WAVE) - 0.5) * fine * 0.5 : 0;
          lr -= d + grit;
          lg -= d + grit;
          lb -= (d + grit) * 0.8;
        }
        if (wet) la += (valueNoise2(seed, THIN, mx / THIN_WAVE, my / THIN_WAVE) - 0.5) * paint.alphaNoise * 0.75;
        if (paint.blooms > 0) {
          const n = valueNoise2(seed, BLOOM, mx / BLOOM_WAVE, my / BLOOM_WAVE);
          const heart = clamp01((n - BLOOM_AT) / 0.05);
          // A drying wash is paler where water ran back into it, and darker along the line it stopped at.
          const edge = Math.max(0, 1 - Math.abs(n - BLOOM_AT) / 0.012) * 0.16;
          lr += (paperRgb[0] - lr) * 0.18 * heart + (bloomEdge[0] - lr) * edge;
          lg += (paperRgb[1] - lg) * 0.18 * heart + (bloomEdge[1] - lg) * edge;
          lb += (paperRgb[2] - lb) * 0.18 * heart + (bloomEdge[2] - lb) * edge;
        }
        if (rim && away < 14) {
          // Where a wash stops, pigment gathers: a darker rim just inside the shore.
          const units = Math.max(0, away) * cell;
          const pool = 0.1 * exp(-units / 2.5) + 0.06 * exp(-units / 6.5);
          lr += (rim[0] - lr) * pool * 2;
          lg += (rim[1] - lg) * pool * 2;
          lb += (rim[2] - lb) * pool * 2;
        }
        if (zoned) {
          // The realm's colour is read at the base grid's four nodes round the point and blended as the ground is, so
          // a border that runs between nodes is not a staircase; sea nodes take no part, so a shore keeps its colour.
          const bx = mx / baseStep - base.ix0;
          const by = my / baseStep - base.iy0;
          const bc = bx < 0 ? 0 : bx > base.cols - 2 ? base.cols - 2 : Math.floor(bx);
          const br = by < 0 ? 0 : by > base.rows - 2 ? base.rows - 2 : Math.floor(by);
          const bu = clamp01(bx - bc);
          const bv = clamp01(by - br);
          let share = 0;
          let alpha = 0;
          let zr = 0;
          let zg = 0;
          let zb = 0;
          for (let k = 0; k < 4; k++) {
            const node = (br + (k >> 1)) * base.cols + bc + (k & 1);
            const realm = input.realm[node];
            if (base.height[node] <= 0) continue;
            const weight = (k & 1 ? bu : 1 - bu) * (k >> 1 ? bv : 1 - bv);
            share += weight;
            const tone = toneOf.get(realm);
            if (!tone) continue;
            const near = zoneFall[Math.round(clamp01(1 - input.edge[node] / ZONE_REACH) * TABLE)];
            const a = (zoned === "filled" ? 0.12 + near * 0.26 : near * 0.3) * strength * weight;
            alpha += a;
            zr += tone[0] * a;
            zg += tone[1] * a;
            zb += tone[2] * a;
          }
          if (alpha > 0 && share > 0) {
            const noise = wet ? (valueNoise2(seed, ZONE, mx / ZONE_WAVE, my / ZONE_WAVE) - 0.5) * 0.14 : 0;
            // In a region window a lake is land under its water, though the base's nodes there are under the sea: the
            // tint fades as land nodes run out, where it would otherwise stop on the base lattice in squares.
            const some = grid.lod < base.lod ? clamp01(2 * share) : 1;
            const za = clamp01((alpha / share + (zoned === "filled" || alpha > 0 ? noise : 0)) * landness * some);
            // The zone is a wash of its own laid over the ground: "over", on straight colours.
            const out = za + la * (1 - za);
            if (out > 0) {
              lr = (zr / alpha * za + lr * la * (1 - za)) / out;
              lg = (zg / alpha * za + lg * la * (1 - za)) / out;
              lb = (zb / alpha * za + lb * la * (1 - za)) / out;
              la = out;
            }
          }
        }
      }

      let sr = sea[0];
      let sg = sea[1];
      let sb = sea[2];
      let sa = 0;
      if (landness < 1) {
        const s = grid.shore;
        const cells = (s[i00] * w00 + s[i10] * w10 + s[i01] * w01 + s[i11] * w11) * gridCells;
        const n = wet ? valueNoise2(seed, SEA_A, mx / SEA_WAVE, my / SEA_WAVE) - 0.5 : 0;
        sr -= n * 30;
        sg -= n * 22;
        sb -= n * 14;
        sa = 0.2 + 0.26 * seaFade[Math.min(TABLE, Math.round((cells / SEA_REACH) * TABLE))];
        if (wet) sa += n * 0.16 + (valueNoise2(seed, SEA_B, mx / SEA_FINE_WAVE, my / SEA_FINE_WAVE) - 0.5) * 0.07;
      }

      const ls = landness * la;
      const ss = (1 - landness) * sa;
      const total = ls + ss;
      if (total <= 0) continue;
      rgba[at] = (lr * ls + sr * ss) / total;
      rgba[at + 1] = (lg * ls + sg * ss) / total;
      rgba[at + 2] = (lb * ls + sb * ss) / total;
      rgba[at + 3] = total * 255;
    }
  }
  return { cols, rows, rgba };
}

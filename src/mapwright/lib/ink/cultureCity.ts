/*
 * What the builders' cultures add to a city seen from far (#1456). Where the sheet is too small for yards (below
 * `YARD_FROM` units a metre), the blocks themselves carry the difference: a dwarven block is walled in dark stone
 * round a courtyard, an elven one is lined with tree crowns along its streets, a halfling's has its middle in garden
 * green. Everything is ink only, drawn from the model's own blocks and never changing them; the houses erase their
 * footprints from what is laid here, so it shows only in the free ground. The human city adds nothing.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { YARD_FROM } from "@/mapwright/lib/ink/cultureYard";
import type { Roofing } from "@/mapwright/lib/ink/inkRoofs";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import type { Block } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const CROWN = stage("ink.culture.crown");

/** Sheet units between two crowns along a street, and the radius of one. */
const CROWN_GAP = 10;
const CROWN_R = 1.8;
/** Sheet units a crown stands inside the block's edge. */
const CROWN_STEP = 2.6;
/** The most crowns, shrubs one block takes: a block is a few hundred units round at most. */
const MOST = 12;
/** How far a garden's middle is drawn inside the block's rim: the share it keeps of the way to the centre. */
const GARDEN_KEEP = 0.62;

/** The ring pulled toward its centroid, `keep` of the way out. */
function inset(ring: readonly Point[], keep: number): Point[] {
  const [cx, cy] = ringCentroid(ring as Point[]);
  return ring.map(([x, y]): Point => [cx + (x - cx) * keep, cy + (y - cy) * keep]);
}

/** Whether a city's drawing adds anything of its own at this scale. */
export function cityExtras(k: number): boolean {
  return k < YARD_FROM;
}

export function inkCultureCity(roofing: Roofing, blocks: readonly Block[], t: number): void {
  const { sheet, pen, mood, culture } = roofing.input;
  if (culture === "human" || !cityExtras(sheet.k)) return;
  const { k, seed } = sheet;
  const crowns: number[] = [];
  const shrubs: number[] = [];
  const courtyards: number[][] = [];
  for (const block of blocks) {
    if (block.born > t || block.gone <= t) continue;
    const ring = block.ring;
    if (ring.length < 3) continue;
    const [cx, cy] = ringCentroid(ring);
    if (!sheet.visible(cx, cy, 40)) continue;
    const key = keyAt(cx, cy, 21);
    const flatRing = ring.flatMap(([x, y]) => [sheet.x(x), sheet.y(y)]);
    if (culture === "dwarven") {
      courtyards.push(flatRing);
      pen.edges(flatRing, true, { id: "culture-block", weight: 2, key, alpha: 0.9 });
    } else if (culture === "halfling") {
      roofing.brush.wash(shapeOf([inset(ring, GARDEN_KEEP).flatMap(([x, y]) => [sheet.x(x), sheet.y(y)])], true), { id: "halfling-block", pigment: "green", strength: 0.8, key });
      for (let i = 0; i < 4; i++) {
        const [px, py] = inset(ring, 0.3 + 0.5 * rand01(seed, CROWN, Math.round(cx), Math.round(cy), i))[Math.floor(rand01(seed, CROWN, Math.round(cx), Math.round(cy), 20 + i) * ring.length)];
        shrubs.push(sheet.x(px), sheet.y(py), 0.9);
      }
    } else {
      // Crowns along the block's edges, a step inside them, and one in its middle.
      let carried = 0;
      let placed = 0;
      for (let i = 0; i < ring.length && placed < MOST; i++) {
        const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
        const len = Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1])) * k;
        for (let d = CROWN_GAP - carried; d < len && placed < MOST; d += CROWN_GAP, placed++) {
          const f = d / len;
          const [x, y] = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
          // A step inside the edge, toward the block's middle, clear of the street's own fill.
          const away = Math.sqrt((cx - x) * (cx - x) + (cy - y) * (cy - y)) || 1;
          const step = CROWN_STEP / k / away;
          crowns.push(sheet.x(x + (cx - x) * step), sheet.y(y + (cy - y) * step), CROWN_R);
        }
        carried = (carried + len) % CROWN_GAP;
      }
      crowns.push(sheet.x(cx), sheet.y(cy), CROWN_R * 1.5);
    }
  }
  const { sink } = roofing;
  if (courtyards.length) sink.push("ink", { t: "fill", shape: shapeOf(courtyards, true), rgb: mood.deep, alpha: 0.16 * mood.shade });
  if (crowns.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(crowns), rgb: mood.greenInk, alpha: mood.bare ? 0.5 : 0.75, outline: { rgb: mood.greenInk, alpha: 0.9, width: 0.7 } });
  if (shrubs.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(shrubs), rgb: mood.greenInk, alpha: 0.35, outline: { rgb: mood.greenInk, alpha: 0.9, width: 0.7 } });
}

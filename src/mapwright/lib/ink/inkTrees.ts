/*
 * Trees in plan (#1456): a wood's rim and heart, the lone tree drawn whole, the orchard's small round crowns,
 * and how much of a wood is drawn when it is seen from far off.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import type { Roofing } from "@/mapwright/lib/ink/inkRoofs";
import { GREEN_INK } from "@/mapwright/lib/ink/palette";
import { TREE_STRIDE } from "@/mapwright/lib/ink/townIndex";
import type { OpSink } from "@/mapwright/lib/ink/types";
import { quantise } from "@/mapwright/lib/town/params";
import { TREE_KINDS, type TownModel } from "@/mapwright/public/town";

const FAR = stage("ink.tree.far");

const TREE_CELL = 16;
/** A crown this small on the sheet is a dot, and a wood is only its edge. */
const TINY_CROWN = 1.6;
const REACH_FOR_EDGE = 2.4;
const ORCHARD_CROWN = 0.8;
/** A wood seen from far off is drawn with these shares of its crowns, or it is a sheet of stipple. */
export const FAR_EDGE_SHARE = 0.32;
export const FAR_HEART_SHARE = 0.05;
const FAR_CROWN = 5;
const FAR_SHEET = 0.8;

/** Whether a wood is seen from too far for each of its trees: a small crown, or a city's height. */
export function isFar(crown: number, k: number): boolean {
  return crown < FAR_CROWN || k < FAR_SHEET;
}

export function inkTrees(roofing: Roofing, town: TownModel, sink: OpSink): void {
  const { sheet, hand, pen, furniture } = roofing.input;
  const { trees } = town.outskirts;
  const count = Math.floor(trees.length / TREE_STRIDE);
  if (!count) return;
  const at = (i: number, n: number) => trees[TREE_STRIDE * i + n];
  const kinds = Array.from({ length: count }, (_, i) => TREE_KINDS[at(i, 5)]);
  // Only a wood has a heart and a rim; a lone tree and an orchard tree are each drawn whole.
  const cells = new Map<number, number[]>();
  const cellKey = (cx: number, cy: number) => (cx + 32768) * 65536 + (cy + 32768);
  for (let i = 0; i < count; i++) {
    if (kinds[i] !== "wood") continue;
    const key = cellKey(Math.floor(at(i, 0) / TREE_CELL), Math.floor(at(i, 1) / TREE_CELL));
    const list = cells.get(key);
    if (list) list.push(i);
    else cells.set(key, [i]);
  }
  const dots: number[] = [];
  const k = sheet.k;

  for (let i = 0; i < count; i++) {
    const [x, y, r] = [at(i, 0), at(i, 1), at(i, 2)];
    if (!sheet.visible(x, y, r + 4)) continue;
    let inside = false;
    if (kinds[i] === "wood") {
      const cx = Math.floor(x / TREE_CELL);
      const cy = Math.floor(y / TREE_CELL);
      const quadrants = [false, false, false, false];
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        for (let gx = cx - 1; gx <= cx + 1; gx++) {
          for (const j of cells.get(cellKey(gx, gy)) ?? []) {
            if (j === i) continue;
            const dx = at(j, 0) - x;
            const dy = at(j, 1) - y;
            const reach = REACH_FOR_EDGE * (r + at(j, 2));
            if (dx * dx + dy * dy <= reach * reach) quadrants[Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 0 : 1) : dy > 0 ? 2 : 3] = true;
          }
        }
      }
      inside = quadrants.every(Boolean);
    }
    // An orchard is kept: small round crowns, where a wild tree takes the hand's own shape.
    const orchard = kinds[i] === "orchard";
    const sr = r * k * (orchard ? ORCHARD_CROWN : 1);
    const key = keyAt(x, y, 7);
    const style = orchard ? "disc" : hand.tree;
    if (kinds[i] === "wood" && isFar(sr, k)) {
      if (rand01(sheet.seed, FAR, quantise(x), quantise(y)) >= (inside ? FAR_HEART_SHARE : FAR_EDGE_SHARE)) continue;
    }
    const stamp = () => furniture.tree(pen, roofing.brush, sheet.x(x), sheet.y(y), sr, style, !inside, key);
    if (sr >= TINY_CROWN) {
      if (!inside || !roofing.draft) stamp();
    } else if (kinds[i] !== "wood") {
      dots.push(sheet.x(x), sheet.y(y), Math.max(0.6, sr));
    } else if (!inside) {
      stamp();
    }
  }
  if (dots.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(dots), rgb: GREEN_INK, alpha: 0.8 });
  roofing.commit();
}

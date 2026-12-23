/*
 * The trees that stand alone in plan (#1456): the lone tree drawn whole and the orchard's small round crowns.
 * The woods are `inkWoods.ts`.
 */
import { crownScale } from "@/mapwright/lib/ink/cultureBuildings";
import { charInk, charredAt, charTree } from "@/mapwright/lib/ink/declineFire";
import { wetAt } from "@/mapwright/lib/ink/declineFlood";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import type { Roofing } from "@/mapwright/lib/ink/inkRoofs";
import { TREE_STRIDE } from "@/mapwright/lib/ink/townIndex";
import type { OpSink } from "@/mapwright/lib/ink/types";
import { TREE_KINDS, type TownModel } from "@/mapwright/public/town";

/** A crown this small on the sheet is a dot. */
const TINY_CROWN = 1.6;
const ORCHARD_CROWN = 0.8;
export function inkTrees(roofing: Roofing, town: TownModel, sink: OpSink): void {
  const { sheet, hand, pen, furniture, mood, culture } = roofing.input;
  const { trees } = town.outskirts;
  const count = Math.floor(trees.length / TREE_STRIDE);
  if (!count) return;
  const at = (i: number, n: number) => trees[TREE_STRIDE * i + n];
  const dots: number[] = [];
  const k = sheet.k;

  // A wood's trees are massed by `inkWoods`, with the ground; here are those that stand alone.
  for (let i = 0; i < count; i++) {
    const [x, y, r] = [at(i, 0), at(i, 1), at(i, 2)];
    const kind = TREE_KINDS[at(i, 5)];
    if (kind === "wood" || !sheet.visible(x, y, r + 4)) continue;
    // An orchard is kept: small round crowns, where a wild tree takes the hand's own shape.
    const orchard = kind === "orchard";
    const sr = r * k * (orchard ? ORCHARD_CROWN : 1) * crownScale(culture, sheet.seed, x, y);
    if (roofing.input.harm) {
      // An abandoned town's water has drowned its trees.
      if (roofing.input.decline === "abandoned" && wetAt(roofing.input, x, y)) continue;
      if (charredAt(roofing.input, x, y)) {
        charTree(pen, sheet.x(x), sheet.y(y), Math.max(1.4, sr), hand.tree, keyAt(x, y, 7), charInk(mood));
        continue;
      }
    }
    if (sr >= TINY_CROWN) {
      furniture.tree(pen, roofing.brush, sheet.x(x), sheet.y(y), sr, orchard ? "disc" : hand.tree, keyAt(x, y, 7), mood);
    } else {
      dots.push(sheet.x(x), sheet.y(y), Math.max(0.6, sr));
    }
  }
  if (dots.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(dots), rgb: mood.greenInk, alpha: mood.bare ? 0.5 : 0.8 });
  roofing.commit();
}

/*
 * The marks of bare ground (#1456, story 10, design 12 frames 07 and 10): short curved dunes in the sand, and cracks in
 * the ice, set on the same position-keyed lattice as the woods and the mountains (`landStampKit.ts`). They are small
 * and thin, so they are laid under everything else that stands on the land.
 */
import { stage } from "@/mapwright/lib/hash";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { CANVAS_UNIT, clearingOf, fieldOf, spotsOf, tierAt, type LevelRule } from "@/mapwright/lib/ink/land/landStampKit";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import type { OpSink } from "@/mapwright/lib/ink/types";
import { landAt } from "@/mapwright/lib/land/eras";

const DUNE = stage("ink.land.stamp.dune");
const CRACK = stage("ink.land.stamp.crack");

/** The canvas's dune cell is 15 of its units (6 km), 9 once it was near. */
const DUNE_RULE: LevelRule = { cell: 15 * CANVAS_UNIT, levels: 4, minU: 8, fullU: 14, outU: 26, deadU: 60 };
const CRACK_RULE: LevelRule = { cell: 13 * CANVAS_UNIT, levels: 4, minU: 8, fullU: 14, outU: 26, deadU: 60 };
const SAND = 5;
const ICE = 0;
/** The share of dune spots that hold a dune. */
const DUNE_SHARE = 0.72;
const CRACK_SHARE = 0.6;
/** Units: the half length of a dune before its roll, and of a crack. */
const DUNE_SIZE = 3.6;
const CRACK_SIZE = 4.6;

/** Dunes on sand and cracks on ice: ink only, in the hand's pen. */
export function drawDesert(draw: LandDraw, sink: OpSink): void {
  const { pen, sheet, mood } = draw;
  const field = fieldOf(draw);
  const era = landAt(draw.model, draw.growth);
  const cleared = clearingOf(era.settlements, (s) => tierAt(s, draw.growth));
  const margin = 20 / sheet.k;
  const dots: number[] = [];
  for (const spot of spotsOf(draw, DUNE_RULE, DUNE, margin)) {
    if (spot.h1 > DUNE_SHARE || !field.at(spot.x, spot.y) || field.height() <= 0 || field.biome() !== SAND || field.ridge() > 0.2) continue;
    if (cleared(spot.x, spot.y)) continue;
    const z = DUNE_SIZE * (0.7 + 0.6 * spot.h2) * spot.grow;
    if (z < 1.2) continue;
    const x = sheet.x(spot.x);
    const y = sheet.y(spot.y);
    const arc: number[] = [];
    for (let n = 0; n <= 6; n++) {
      const t = n / 6;
      const a = (1 - t) * (1 - t);
      const b = 2 * t * (1 - t);
      const c = t * t;
      arc.push(a * (x - z) + b * (x - z * 0.1) + c * (x + z), a * y + b * (y - z * 0.75) + c * (y - z * 0.05));
    }
    pen.line(arc, false, { id: "dune", weight: 0, rgb: mood.trailInk, alpha: 0.75, key: keyAt(spot.x, spot.y, 90) });
    for (let d = 0; d < 3; d++) dots.push(x - z * 0.4 + d * z * 0.45, y + z * 0.3 + (d % 2) * z * 0.2, 0.45);
  }
  if (dots.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(dots), rgb: mood.trailInk, alpha: 0.55 });
  for (const spot of spotsOf(draw, CRACK_RULE, CRACK, margin)) {
    if (spot.h1 > CRACK_SHARE || !field.at(spot.x, spot.y) || field.height() <= 0 || field.biome() !== ICE) continue;
    const z = CRACK_SIZE * (0.7 + 0.6 * spot.h2) * spot.grow;
    if (z < 1.4) continue;
    const x = sheet.x(spot.x);
    const y = sheet.y(spot.y);
    // A crack runs and turns twice; its branch leaves the middle.
    const lean = spot.h1 < 0.3 ? -1 : 1;
    pen.line([x - z, y + lean * z * 0.2, x - z * 0.3, y - lean * z * 0.15, x + z * 0.35, y + lean * z * 0.22, x + z, y - lean * z * 0.1], false, {
      id: "crack",
      weight: 0,
      rgb: mood.crack,
      alpha: 0.5,
      key: keyAt(spot.x, spot.y, 91),
    });
    pen.line([x - z * 0.3, y - lean * z * 0.15, x - z * 0.1, y - lean * z * 0.7], false, { id: "crack:branch", weight: 0, rgb: mood.crack, alpha: 0.4, key: keyAt(spot.x, spot.y, 92) });
  }
  pen.flush(sink, "ink");
}

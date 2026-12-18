/*
 * A river's course as the lettering reads it (#1456, story 10): the part the sheet shows, projected to units,
 * straightened to its few big bends and smoothed again so its letters can follow it, cut to the sheet's inner part,
 * and told how wide the ink is so a name sits beside it and never on it.
 */
import { riverWidth, visibleRuns } from "@/mapwright/lib/ink/land/landLines";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import type { LinePath } from "@/mapwright/lib/ink/streetSpots";
import { clipPath, pathOf } from "@/mapwright/lib/ink/textPath";
import { chaikin, simplifyLine } from "@/mapwright/lib/polyline";
import type { LandRiver } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

/** Units: the bends a river's name rides are the ones this much off the straight; smaller wiggles are ignored. */
const BEND = 4;
/** The share of the sheet a river's name keeps from its edge. */
const INSET = 0.06;
/** The longest stretches kept for a name to be tried on. */
const STRETCHES = 3;
/** Units of clear water between the ink's edge and the letters' foot. */
const MARGIN = 1.2;

export function riverLines(draw: LandDraw, river: LandRiver): LinePath[] {
  const { sheet, view } = draw;
  const box = { x0: sheet.width * INSET, y0: sheet.height * INSET, x1: sheet.width * (1 - INSET), y1: sheet.height * (1 - INSET) };
  const half = riverWidth(Math.max(...river.flow), false, view.width) / 2 + MARGIN;
  return visibleRuns(river.points, sheet)
    .flatMap((run) => {
      const units = run.map(([x, y]): Point => [sheet.x(x), sheet.y(y)]);
      return clipPath(chaikin(simplifyLine(units, BEND), 3), box);
    })
    .map((part) => ({ path: pathOf(part), halfWidth: half, centred: false }))
    .sort((a, b) => b.path.length - a.path.length)
    .slice(0, STRETCHES);
}

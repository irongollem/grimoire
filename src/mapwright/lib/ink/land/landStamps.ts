/*
 * What stands on the ground (#1456, story 10): the marks of bare ground, the woods and the mountains, laid in the
 * canvas's order, far to near, so a wood in front of a range covers its foot and a range in front of a wood covers
 * the trees behind it. The wash of every part goes under every line.
 */
import { drawDesert } from "@/mapwright/lib/ink/land/landDesert";
import { drawStamp, mountainBoxes, placeMountains } from "@/mapwright/lib/ink/land/landMountains";
import { drawTreeRow, placeTrees, ROW, woodMass } from "@/mapwright/lib/ink/land/landTrees";
import { drawFields } from "@/mapwright/lib/ink/land/landRegion";
import type { LandDraw, LandPart } from "@/mapwright/lib/ink/land/landTypes";
import type { Box } from "@/mapwright/lib/ink/types";

export const landStamps: LandPart = (draw, sink) => {
  drawDesert(draw, sink);
  drawFields(draw, sink);
  woodMass(draw, sink);
  const mountains = placeMountains(draw);
  let next = 0;
  for (const row of placeTrees(draw)) {
    while (next < mountains.length && mountains[next].y < row.row * ROW) drawStamp(draw, sink, mountains[next++]);
    drawTreeRow(draw, sink, row);
  }
  while (next < mountains.length) drawStamp(draw, sink, mountains[next++]);
  draw.brush.flush(sink);
};

/** The sheet-unit boxes of the mountains and hills, for the lettering to keep clear of. */
export function stampBoxes(draw: LandDraw): Box[] {
  return mountainBoxes(draw);
}

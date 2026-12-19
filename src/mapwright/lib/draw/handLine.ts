/*
 * A drawn line as the map's hand would rule it (#1456): the Surveyor's is straight, the Quill's and the Monk's
 * waver. Keyed by position, so the line holds still while others are drawn.
 */
import { randRange, stage } from "@/mapwright/lib/hash";
import { subdivide } from "@/mapwright/lib/polyline";
import type { Hand } from "@/mapwright/public/ink";
import type { Point } from "@/mapwright/public/types";

const WAVER = stage("draw.waver");
/** Metres between the points a rough line bends at, and how far off the ruled line each may sit. */
const SPACING = 8;
const WANDER = 1.6;

export function handLine(points: readonly Point[], closed: boolean, hand: Hand): string {
  const ring = closed ? [...points, points[0]] : [...points];
  const line =
    hand === "surveyor" || ring.length < 2
      ? ring
      : subdivide(ring, SPACING).map(([x, y]): Point => {
          const [ix, iy] = [Math.round(x * 10), Math.round(y * 10)];
          return [x + randRange(0, WAVER, ix, iy, -WANDER, WANDER), y + randRange(0, WAVER, ix, iy, -WANDER, WANDER, 1)];
        });
  return line.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("");
}

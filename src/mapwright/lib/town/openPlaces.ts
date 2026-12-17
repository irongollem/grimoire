/*
 * The small open places of the town (#1456): churchyards, gardens and lesser markets on a loose lattice, so the
 * houses do not fill every block alike. `born` here is raw time.
 */
import { rand01, randRange, stage } from "@/mapwright/lib/hash";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { idAt } from "@/mapwright/lib/town/params";
import type { OpenPlace, RawLandmark } from "@/mapwright/lib/town/stageTypes";
import { direction } from "@/mapwright/lib/trig";
import type { Point, Rect, Seed } from "@/mapwright/public/types";

const PLACE = stage("town.openPlace");
const EDGE = stage("town.openPlace.edge");

const SPACING = 300;
const JITTER = 90;
const OCCUPIED = 0.45;
const LEAST_RADIUS = 14;
const MOST_RADIUS = 28;
const FIRST_RAW = 0.3;
const LAST_RAW = 1.24;
const OFF_LANDMARK = 30;
const PAVED = 0.4;
const CORNERS = 8;
const CELL = 64;

export function makeOpenPlaces(input: {
  seed: Seed;
  bounds: Rect;
  raw: (x: number, y: number) => number;
  canBuild: (x: number, y: number) => boolean;
  landmarks: readonly Pick<RawLandmark, "at" | "radius">[];
}): OpenPlace[] {
  const { seed, bounds, raw, canBuild, landmarks } = input;
  const out: OpenPlace[] = [];
  for (let j = Math.floor(bounds.y0 / SPACING); j <= Math.ceil(bounds.y1 / SPACING); j++) {
    for (let i = Math.floor(bounds.x0 / SPACING); i <= Math.ceil(bounds.x1 / SPACING); i++) {
      if (rand01(seed, PLACE, i, j) >= OCCUPIED) continue;
      const x = i * SPACING + randRange(seed, PLACE, i, j, -JITTER, JITTER, 1);
      const y = j * SPACING + randRange(seed, PLACE, i, j, -JITTER, JITTER, 2);
      const radius = randRange(seed, PLACE, i, j, LEAST_RADIUS, MOST_RADIUS, 3);
      if (x - radius < bounds.x0 || x + radius > bounds.x1 || y - radius < bounds.y0 || y + radius > bounds.y1) continue;
      const born = raw(x, y);
      if (born < FIRST_RAW || born > LAST_RAW || !canBuild(x, y)) continue;
      const crowded = landmarks.some(({ at, radius: other }) => {
        const reach = radius + other + OFF_LANDMARK;
        return (x - at[0]) * (x - at[0]) + (y - at[1]) * (y - at[1]) < reach * reach;
      });
      if (crowded) continue;
      const turn = rand01(seed, PLACE, i, j, 4);
      const ring = Array.from({ length: CORNERS }, (_, k): Point => {
        const [cos, sin] = direction(((k + turn) / CORNERS) * 2 * Math.PI);
        const r = radius * randRange(seed, EDGE, i, j, 0.75, 1, k);
        return [x + cos * r, y + sin * r];
      });
      const kind = rand01(seed, PLACE, i, j, 5) < PAVED ? "market" : "green";
      out.push({ x, y, radius, square: { id: idAt("sq", x, y), stages: [{ kind, born, ring }] } });
    }
  }
  return out;
}

/** The places no wall runs through: walls are decided after the places, so whoever knows them filters. */
export function clearOfRuns(places: readonly OpenPlace[], runs: readonly Point[][], margin: number): OpenPlace[] {
  return places.filter((p) => runs.every((run) => nearestOnPolyline(run, p.x, p.y).distance >= p.radius + margin));
}

/** Which place a point is in, filed by bucket so a lot need not ask every one. */
export function openIndex(places: readonly OpenPlace[]): (x: number, y: number) => OpenPlace | null {
  const cells = new Map<string, OpenPlace[]>();
  for (const place of places) {
    const { x, y, radius } = place;
    for (let cx = Math.floor((x - radius) / CELL); cx <= Math.floor((x + radius) / CELL); cx++) {
      for (let cy = Math.floor((y - radius) / CELL); cy <= Math.floor((y + radius) / CELL); cy++) {
        const key = `${cx},${cy}`;
        const held = cells.get(key);
        if (held) held.push(place);
        else cells.set(key, [place]);
      }
    }
  }
  return (x, y) => {
    const held = cells.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`);
    return held?.find((p) => pointInRing(p.square.stages[0].ring, x, y)) ?? null;
  };
}

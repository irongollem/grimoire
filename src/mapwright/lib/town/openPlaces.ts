/*
 * The small open places of the town (#1456): churchyards, gardens and lesser markets on a loose lattice, so the
 * houses do not fill every block alike. `born` here is raw time.
 */
import { rand01, randRange, stage } from "@/mapwright/lib/hash";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { idAt, MAX_BORN } from "@/mapwright/lib/town/params";
import type { OpenPlace, RawLandmark } from "@/mapwright/lib/town/stageTypes";
import { angleOf, direction } from "@/mapwright/lib/trig";
import type { Square } from "@/mapwright/public/town";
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
const FEWEST_CORNERS = 6;
const MOST_CORNERS = 9;
/** How far each corner may be turned off its even place, in steps (under half, so the ring never folds). */
const TURN_OFF = 0.32;
/** The shortest a corner stands from the middle, as a share of the radius. */
const LEAST_REACH = 0.62;
/** At most this share of the radius is taken off along the place's short axis. */
const MOST_SQUASH = 0.3;
const CELL = 64;
/** The directions a small open place is looked at from, and how many of them must have a house in them. */
const SECTORS = 8;
const HOUSED_SECTORS = 5;
/** A house counts as round a place when it stands this far past the place's rim. */
const HOUSE_REACH = 60;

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
      if (raw(x, y) < FIRST_RAW || !canBuild(x, y)) continue;
      const born = raw(x, y);
      if (born > LAST_RAW) continue;
      const crowded = landmarks.some(({ at, radius: other }) => {
        const reach = radius + other + OFF_LANDMARK;
        return (x - at[0]) * (x - at[0]) + (y - at[1]) * (y - at[1]) < reach * reach;
      });
      if (crowded) continue;
      const turn = rand01(seed, PLACE, i, j, 4);
      // Not a regular figure: its own number of corners, each off its even place and its own distance out, and
      // the whole squashed along an axis of its own.
      const corners = FEWEST_CORNERS + Math.floor(rand01(seed, PLACE, i, j, 6) * (MOST_CORNERS - FEWEST_CORNERS + 1));
      const [ax, ay] = direction(rand01(seed, PLACE, i, j, 7) * Math.PI);
      const squash = randRange(seed, PLACE, i, j, 0, MOST_SQUASH, 8);
      const ring = Array.from({ length: corners }, (_, k): Point => {
        const off = randRange(seed, EDGE, i, j, -TURN_OFF, TURN_OFF, k + 100);
        const [cos, sin] = direction(((k + off + turn) / corners) * 2 * Math.PI);
        const along = cos * ax + sin * ay;
        const r = radius * randRange(seed, EDGE, i, j, LEAST_REACH, 1, k) * (1 - squash * along * along);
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

/**
 * A small open place belongs among houses: it shows once houses stand in `HOUSED_SECTORS` of the eight directions
 * round it, within `HOUSE_REACH` of its rim, and one that never has them is left out. Where the town runs out
 * beside it (a green on the edge, a market in a field) there are houses on one side only, and the place reads
 * as a bare disc. `born` is on the dated clock; so are the squares.
 */
export function amongHouses(squares: readonly Square[], houses: readonly { at: Point; born: number }[]): Square[] {
  return squares.flatMap((square) => {
    const { ring } = square.stages[0];
    const [x, y] = ringCentroid(ring);
    const rim = Math.max(...ring.map(([px, py]) => Math.sqrt((px - x) * (px - x) + (py - y) * (py - y))));
    const first = Array.from({ length: SECTORS }, () => Infinity);
    for (const { at, born } of houses) {
      const dx = at[0] - x;
      const dy = at[1] - y;
      const length = Math.sqrt(dx * dx + dy * dy);
      if (length > rim + HOUSE_REACH) continue;
      const sector = Math.min(SECTORS - 1, Math.floor(((angleOf(dx, dy) + Math.PI) / (2 * Math.PI)) * SECTORS));
      first[sector] = Math.min(first[sector], born);
    }
    first.sort((a, b) => a - b);
    const when = first[HOUSED_SECTORS - 1];
    // Never, or only after the last stop of the slider.
    if (when > MAX_BORN) return [];
    return [{ ...square, stages: square.stages.map((s) => ({ ...s, born: Math.max(s.born, when) })) }];
  });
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

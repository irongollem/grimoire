/*
 * Pinned houses (#1456, "Make this a place"): a DM taps a house and makes it a child place with a "house" pin on its
 * roof. The generated house is gone the moment the seed changes, so the pin carries the building (public/types.ts,
 * PinnedHouse) and this stage stands it again, as a lock of one house: the generator lays locks over a finished
 * town, so a pinned house holds at every population, seed and slider exactly as a locked block does, and what is in
 * its way (the generated houses on its ground, a street through it, a tree) gives way to it.
 *
 * It claims no ground beyond its own and builds no road of its own: a lot is laid on the nearest road of the town it
 * is in, and a house pinned where it stands leaves the town as it was but for that one building, which now has the
 * id `house:<pin id>`. It stands from the founding unless the pin says otherwise (a place the DM made is there
 * whatever the slider says), and one beyond the town's edge stands alone like a farmstead. A house that cannot
 * stand is left out and noted by its pin's id (TownNote).
 */
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { pointInRing, segmentHit } from "@/mapwright/lib/town/geom";
import type { Ground } from "@/mapwright/lib/town/stageTypes";
import type { Building, Lot, TownLock, TownNote, TownRecipe } from "@/mapwright/public/town";
import type { PinnedHouse, Point } from "@/mapwright/public/types";

/** The id of the lock a pinned house is laid as, and of its building: `house:<pin id>`. */
export const HOUSE_LOCK = "house:";
export const houseId = (pinId: string) => `${HOUSE_LOCK}${pinId}`;
export const houseLotId = (pinId: string) => `housed:${pinId}`;
export const isHouseLock = (lock: Pick<TownLock, "id">) => lock.id.startsWith(HOUSE_LOCK);

/** Metres round the footprint that a street is cut at; the town's own houses already keep further off than this. */
const YARD = 0.5;
/** A drawn road or wall this near a footprint is on it. */
const DRAWN_CLEAR = 3;

/** Every corner of the house and its croft. */
const cornersOf = (house: PinnedHouse): Point[] => [...house.parts.flatMap((part) => part.ring), ...(house.lot.garden ?? [])];

/** The corners of a set of points that enclose them all, turning one way (Andrew's monotone chain). */
function hullOf(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: readonly Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length >= 2 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/**
 * The ring of the lock a pinned house is laid as: the hull of the house and its wings, pushed out by the yard. It is
 * the footprint and no more (not the croft, which a street may cross), so a street that passes the house as it did is not cut.
 */
export function houseRing(house: PinnedHouse): Point[] {
  const hull = hullOf(house.parts.flatMap((part) => part.ring));
  const cx = hull.reduce((sum, p) => sum + p[0], 0) / hull.length;
  const cy = hull.reduce((sum, p) => sum + p[1], 0) / hull.length;
  return hull.map(([x, y]): Point => {
    const away = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy)) || 1;
    return [x + ((x - cx) / away) * YARD, y + ((y - cy) / away) * YARD];
  });
}

/** Whether two footprints share ground: a corner of one inside the other, or their sides cross. */
function touches(a: readonly Point[], b: readonly Point[]): boolean {
  if (a.some(([x, y]) => pointInRing(b, x, y)) || b.some(([x, y]) => pointInRing(a, x, y))) return true;
  return a.some((p, i) => b.some((q, j) => segmentHit(p, a[(i + 1) % a.length], q, b[(j + 1) % b.length]) !== null));
}

/** Whether a line the DM drew runs over a footprint or within a stride of it. */
function lineOn(rings: readonly (readonly Point[])[], line: readonly Point[]): boolean {
  if (line.length === 0) return false;
  return rings.some(
    (ring) =>
      ring.some(([x, y]) => nearestOnPolyline(line as Point[], x, y).distance < DRAWN_CLEAR) ||
      line.some(([x, y]) => pointInRing(ring, x, y)) ||
      ring.some((p, i) => line.some((q, j) => j + 1 < line.length && segmentHit(p, ring[(i + 1) % ring.length], q, line[j + 1]) !== null)),
  );
}

/** The house as the lock of one house the generator lays over its town. */
function lockOf(pinId: string, house: PinnedHouse): TownLock {
  const born = house.born ?? 0;
  const lot: Lot = {
    id: houseLotId(pinId),
    born,
    ring: house.lot.ring,
    frontage: house.lot.frontage,
    // Laid on the nearest road of the town it is laid on (locks.ts, `rehomed`).
    road: "",
    block: null,
    ward: null,
    garden: house.lot.garden ? { ring: house.lot.garden, born } : null,
  };
  const building: Building = {
    id: houseId(pinId),
    lot: lot.id,
    born,
    use: house.use,
    zone: house.zone,
    parts: house.parts.map((part) => ({ ...part, born })),
    shade: house.shade,
    pinned: pinId,
  };
  return { id: houseId(pinId), ring: houseRing(house), roads: [], lots: [lot], buildings: [building], landmarks: [], squares: [], trees: [], names: {}, walls: [] };
}

/**
 * The recipe with every pinned house that can stand laid as a lock of its own, and a note for each that cannot. A
 * recipe with no house pin is returned as it is, so a town without one is exactly what it was.
 *
 * A house is left out when it stands in water, or the DM brushed the ground bare under it (`house-in-water`); when a
 * lock holds the ground (`house-in-lock`, except a lock that already holds this very house, which is then the house);
 * or when a drawn road or wall is on it, or an earlier pinned house, by pin id, is (`house-unplaced`). Two pins on
 * one house are therefore one house and a note. Nothing else leaves one out: not the population, the seed or a slider.
 */
export function placeHouses(recipe: TownRecipe, ground: Pick<Ground, "waterGap" | "clear">): { recipe: TownRecipe; notes: TownNote[] } {
  const pinned = recipe.pins.filter((pin) => pin.kind === "house" && pin.house !== undefined).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (pinned.length === 0) return { recipe, notes: [] };
  const notes: TownNote[] = [];
  const stood: { house: PinnedHouse; at: Point }[] = [];
  const locks: TownLock[] = [];
  const lines = [...(recipe.drawn?.roads.map((r) => r.points) ?? []), ...(recipe.drawn?.walls.map((w) => (w.closed ? [...w.points, w.points[0]] : w.points)) ?? [])];
  for (const pin of pinned) {
    const house = pin.house as PinnedHouse;
    const at: Point = [pin.x, pin.y];
    const rings = house.parts.map((part) => part.ring);
    if ([at, ...cornersOf(house)].some(([x, y]) => ground.waterGap(x, y) <= 0) || ground.clear(at[0], at[1]) > 0.5) {
      notes.push({ kind: "house-in-water", ref: pin.id });
      continue;
    }
    const held = recipe.locks.some((lock) => lock.buildings.some((b) => b.id === houseId(pin.id)));
    const ring = houseRing(house);
    const locked = recipe.locks.some(
      (lock) =>
        lock.ring.length > 0 &&
        (pointInRing(lock.ring, at[0], at[1]) || touches(lock.ring, ring) || lock.buildings.some((b) => b.parts.some((part) => rings.some((own) => touches(own, part.ring))))),
    );
    if (locked) {
      if (!held) notes.push({ kind: "house-in-lock", ref: pin.id });
      continue;
    }
    const crowded =
      lines.some((line) => lineOn(rings, line)) ||
      stood.some((other) => rings.some((own) => other.house.parts.some((part) => touches(own, part.ring))) || pointInRing(other.house.lot.ring, at[0], at[1]) || pointInRing(house.lot.ring, other.at[0], other.at[1]));
    if (crowded) {
      notes.push({ kind: "house-unplaced", ref: pin.id });
      continue;
    }
    stood.push({ house, at });
    locks.push(lockOf(pin.id, house));
  }
  return { recipe: locks.length === 0 ? recipe : { ...recipe, locks: [...recipe.locks, ...locks] }, notes };
}

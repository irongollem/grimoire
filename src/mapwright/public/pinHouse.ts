/*
 * The two things the Roll screen asks of a model to make a house a place (#1456, "Make this a place"): which house a
 * tap is on, and the pin that holds it. Pure; the generator's side is lib/town/pinnedHouses.ts.
 */
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import type { Building, TownModel, TownPinKind } from "@/mapwright/public/town";
import type { Pin, Point } from "@/mapwright/public/types";

/** A finger may miss a roof by this much, in metres. */
const NEAR = 1.5;

const gap = (a: Point, b: Point) => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));

/** How far a point is from a footprint: 0 inside, else to its nearest corner or side. */
function away(ring: readonly Point[], at: Point): number {
  if (pointInRing(ring, at[0], at[1])) return 0;
  let least = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const span = dx * dx + dy * dy;
    const t = span === 0 ? 0 : Math.min(1, Math.max(0, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dy) / span));
    least = Math.min(least, gap(at, [a[0] + t * dx, a[1] + t * dy]));
  }
  return least;
}

/**
 * The house a tap is on: the building (a pinned one included) with a part under the point, or else the nearest
 * within a finger's reach. `t` on the born clock leaves out the houses not yet standing at that moment. Landmarks
 * are not houses.
 */
export function houseAt(model: Pick<TownModel, "buildings">, at: Point, t = Infinity): Building | undefined {
  let best: Building | undefined;
  let least = NEAR;
  for (const building of model.buildings) {
    if (building.born > t) continue;
    for (const part of building.parts) {
      const d = away(part.ring, at);
      if (d < least || (d === 0 && best === undefined)) {
        least = d;
        best = building;
      }
    }
  }
  return best;
}

/**
 * The "house" pin that holds a model's building: on its roof, carrying the footprint, the lot and the way it is
 * dressed. It carries no date, so the house stands from the founding at every population. Null when the model has no
 * such building, the building is a pinned one already (open its pin instead: `Building.pinned`), or it has no lot.
 */
export function pinHouse(model: Pick<TownModel, "buildings" | "lots">, buildingId: string, pinId: string, locationId?: string): Pin<TownPinKind> | null {
  const building = model.buildings.find((b) => b.id === buildingId);
  const lot = building && model.lots.find((l) => l.id === building.lot);
  if (!building || !lot || building.pinned !== undefined) return null;
  const [x, y] = ringCentroid(building.parts[0].ring);
  return {
    id: pinId,
    kind: "house",
    x,
    y,
    ...(locationId !== undefined && { locationId }),
    house: {
      parts: building.parts.map(({ ring, ridge, role }) => ({ ring, ridge, role })),
      lot: { ring: lot.ring, frontage: lot.frontage, ...(lot.garden && { garden: lot.garden.ring }) },
      use: building.use,
      zone: building.zone,
      shade: building.shade,
    },
  };
}

/*
 * What stands under a point of the town (#1456, decision 8): the building or landmark a tap means, among those
 * standing at the moment on screen.
 */
import type { PlaceTarget } from "@/mapwright/lib/place/madePlace";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { townAt } from "@/mapwright/lib/town/view";
import { pinHouse } from "@/mapwright/public/pinHouse";
import type { TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** Metres from the point to the footprint: 0 inside any of its rings. */
function distanceTo(rings: readonly Point[][], [x, y]: Point): number {
  let nearest = Infinity;
  for (const ring of rings) {
    if (pointInRing(ring, x, y)) return 0;
    for (let i = 0; i < ring.length; i++) {
      nearest = Math.min(nearest, nearestOnSegment(ring[i], ring[(i + 1) % ring.length], x, y).distance);
    }
  }
  return nearest;
}

const tenth = ([x, y]: Point): Point => [Math.round(x * 10) / 10, Math.round(y * 10) / 10];

/**
 * The footprint the point is in, or else the nearest within `slopMetres`; a landmark wins a tie with a house,
 * so one tapped where the two overlap is the landmark.
 */
export function hitTown(model: TownModel, t: number, point: Point, slopMetres: number): PlaceTarget | null {
  const town = townAt(model, t);
  let best: PlaceTarget | null = null;
  let bestAway = Infinity;
  const offer = (away: number, target: () => PlaceTarget) => {
    // Strictly nearer, so the landmarks, offered first, keep a tie.
    if (away > slopMetres || away >= bestAway) return;
    bestAway = away;
    best = target();
  };

  for (const landmark of town.landmarks) {
    const rings = landmark.stages[0].parts.map((part) => part.ring);
    offer(distanceTo(rings, point), () => ({
      kind: "landmark",
      id: landmark.id,
      landmark: landmark.kind,
      name: town.labels.find((label) => label.kind === "landmark" && label.ref === landmark.id)?.texts[0].text ?? null,
      at: tenth(landmark.at),
      rings,
      angle: landmark.angle,
    }));
  }
  for (const building of town.buildings) {
    // From the whole model: what is on screen is filtered by the moment, and the pin carries the whole building.
    const house = building.pinned === undefined ? pinHouse(model, building.id, building.id) : null;
    // Without a lot there is nothing to hold it by.
    if (!house && building.pinned === undefined) continue;
    const rings = building.parts.map((part) => part.ring);
    offer(distanceTo(rings, point), () => ({
      kind: "house",
      id: building.id,
      landmark: null,
      name: null,
      at: tenth(ringCentroid(rings[0])),
      rings,
      ...(house ? { house } : { pinned: building.pinned }),
    }));
  }
  return best;
}

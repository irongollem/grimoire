/*
 * The land at a year. The model is the fullest land and never reads the growth slider; this is where the slider is
 * read: what has been founded by then (`born <= growth`), what class each road is by then, which realms and
 * borders exist. Coast, rivers and ground are not dated and are not here: they are the model's, whatever the year.
 */
import type { LandBorder, LandModel, LandRealm, LandRoad, LandSettlement } from "@/mapwright/public/land";

/** The class of the road's segment ending at `vertex` in the year `growth`: a track until `since`, then its class. */
export function classAt(road: LandRoad, growth: number, vertex: number): 0 | 1 | 2 {
  return growth >= road.since[vertex] ? road.cls : 0;
}

export interface RoadAt {
  road: LandRoad;
  /** The class at each vertex, in the year asked. */
  classes: (0 | 1 | 2)[];
}

export interface LandEra {
  growth: number;
  settlements: LandSettlement[];
  roads: RoadAt[];
  borders: LandBorder[];
  realms: LandRealm[];
}

export function landAt(model: LandModel, growth: number): LandEra {
  const realms = model.realms.filter((realm) => realm.born <= growth);
  const exists = new Set(realms.map((realm) => realm.id));
  const settlements = model.settlements
    .filter((s) => s.born <= growth)
    .map((s) => (s.realm >= 0 && !exists.has(s.realm) ? { ...s, realm: -1 } : s));
  const roads = model.roads
    .filter((road) => road.born <= growth)
    .map((road) => ({ road, classes: road.points.map((_, vertex) => classAt(road, growth, vertex)) }));
  const borders = model.borders.filter((border) => border.born <= growth);
  return { growth, settlements, roads, borders, realms };
}

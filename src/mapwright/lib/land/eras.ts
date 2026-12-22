/*
 * The land at a year. The model is the fullest land and never reads the growth slider; this is where the slider is
 * read: what has been founded by then (`born <= growth`), what class each road is by then, which realms and
 * borders exist, and who holds what. Coast, rivers and ground are not dated and are not here: they are the model's,
 * whatever the year. Nothing here generates: a land with a history already holds every state it has had.
 */
import { nodeOf } from "@/mapwright/lib/land/nodes";
import { edgeFor, labelOf } from "@/mapwright/lib/land/realms";
import type { LandBorder, LandHistory, LandModel, LandRealm, LandRoad, LandSettlement } from "@/mapwright/public/land";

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

/** Who holds the ground in one year. Arrays are shared: never write to them. */
export interface RealmEra {
  /** Per base node, the realm holding it that year; -1 water and land nobody holds. */
  realm: Int8Array;
  /** `grid.edge` for that year's borders. */
  edge: Float32Array;
  /** The realms that hold anything that year, lettered where each is widest that year. */
  realms: LandRealm[];
  /** Zone tone by realm id. */
  tone: (id: number) => number;
}

/** States of the realm map kept per history: a year slider goes to and fro between neighbours. */
const KEPT = 4;
/** By moment, the one asked last at the end. An answer depends on the model and the moment only. */
const kept = new WeakMap<LandHistory, Map<number, RealmEra>>();

export function realmEra(model: LandModel, growth: number): RealmEra {
  const { history, grid } = model;
  if (!history) {
    return { realm: grid.realm, edge: grid.edge, realms: model.realms.filter((r) => r.born <= growth), tone: (id) => id };
  }
  const k = momentAt(history.moments, growth);
  const tone = (id: number): number => history.realms.find((r) => r.id === id)?.tone ?? id;
  // The last state is the land's own: today comes out exact, and every cache keyed on these arrays is shared.
  if (k === history.moments.length - 1) return { realm: grid.realm, edge: grid.edge, realms: model.realms, tone };
  let held = kept.get(history);
  if (!held) kept.set(history, (held = new Map()));
  let era = held.get(k);
  if (era) held.delete(k);
  else era = eraOf(model, history, k, tone);
  held.set(k, era);
  if (held.size > KEPT) held.delete(held.keys().next().value as number);
  return era;
}

/** The last moment at or before `growth` (the first when there is none). */
function momentAt(moments: readonly number[], growth: number): number {
  let lo = 0;
  let hi = moments.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (moments[mid] <= growth) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function eraOf(model: LandModel, history: LandHistory, k: number, tone: RealmEra["tone"]): RealmEra {
  const { grid } = model;
  const owners = history.owners[k];
  const realm = new Int8Array(grid.realm.length);
  for (let i = 0; i < realm.length; i++) realm[i] = history.cell[i] < 0 ? -1 : owners[history.cell[i]];
  const edge = edgeFor(grid, realm);
  const present = new Set(owners);
  const realms: LandRealm[] = history.realms
    .filter((span) => present.has(span.id))
    .map((span) => {
      const seat = model.settlements.find((s) => s.id === span.seat) as LandSettlement;
      return {
        id: span.id,
        name: span.name,
        seat: span.seat,
        born: span.from,
        label: labelOf(grid, realm, edge, span.id, [seat.x, seat.y]),
      };
    });
  return { realm, edge, realms, tone };
}

export function landAt(model: LandModel, growth: number): LandEra {
  const era = realmEra(model, growth);
  const exists = new Set(era.realms.map((realm) => realm.id));
  // A settlement reports the realm holding its ground that year; one no realm holds today stays held by none.
  const settlements = model.settlements
    .filter((s) => s.born <= growth)
    .map((s) => {
      if (s.realm < 0) return s;
      const holder = era.realm[nodeOf(model.grid, s.x, s.y)];
      const realm = exists.has(holder) ? holder : -1;
      return realm === s.realm ? s : { ...s, realm };
    });
  const roads = model.roads
    .filter((road) => road.born <= growth)
    .map((road) => ({ road, classes: road.points.map((_, vertex) => classAt(road, growth, vertex)) }));
  const borders = model.borders.filter((border) => border.born <= growth && (border.until === undefined || growth < border.until));
  return { growth, settlements, roads, borders, realms: era.realms };
}

/*
 * "Make this a place" (#1456, decision 8): a building or landmark of the rolled map becomes a child place. It is
 * a draft on the screen until "Keep this map" writes it.
 */
import { randInt, stage } from "@/mapwright/lib/hash";
import { PLACE_NAME_PARTS } from "@/mapwright/lib/place/placeNameParts";
import { pointInRing } from "@/mapwright/lib/town/geom";
import type { LandmarkKind, TownPinKind } from "@/mapwright/public/town";
import type { DrawnDistrict, Pin, Point } from "@/mapwright/public/types";
import type { LocationType } from "@/types/location.types";

/** What the DM tapped on the map. */
export interface PlaceTarget {
  /** "cut" is the square a battle map was cut from. */
  kind: "house" | "landmark" | "cut";
  /** The model's own id of the building or landmark, for telling two taps apart. */
  id: string;
  landmark: LandmarkKind | null;
  /** The name printed beside a landmark; null for a house. */
  name: string | null;
  /** Where its pin goes, in the recipe's metres. */
  at: Point;
  /** Its outlines, for showing which one was taken. */
  rings: Point[][];
  /** A house's pin, to take its id and place (`pinHouse`): it carries the building, so it stands through a Reroll. */
  house?: Pin<TownPinKind>;
  /** The pin that already holds this house; absent for any other. */
  pinned?: string;
  /** The way a landmark faces, so that one pinned where it stands stays as it is. */
  angle?: number;
}

export const MADE_PLACE_TYPES = ["building", "tavern", "inn", "store", "dungeon", "wilds"] as const satisfies readonly LocationType[];
export type MadePlaceType = (typeof MADE_PLACE_TYPES)[number];

export interface MadePlace {
  /** Minted when it is made, so the pin can name it before it is written. */
  id: string;
  name: string;
  location_type: MadePlaceType;
  /** "Stands since": `locations.era_start`; null when it has always been here. */
  era_start: number | null;
  parent_id: string;
  target: PlaceTarget;
  /** A battle map cut here: its side in 5 ft squares, the map it was drawn into, and the buildings the DM picked
   *  to be rooms of it. */
  cut?: { squares: number; mapId: string; rooms: CutRoom[] };
}

/** A building of a cut that becomes a room of it. Its ids are minted with the cut, so a Keep tried again rewrites. */
export interface CutRoom {
  id: string;
  regionId: string;
  /** `CutBuilding.id`. */
  buildingId: string;
  name: string;
}

/** The recipe pin that holds what was made a place; null for a target the generator has nothing to pin. */
export function madePin(made: MadePlace, pinId: string): Pin<TownPinKind> | null {
  const { kind, landmark, at, angle, house } = made.target;
  if (kind === "cut") return { id: pinId, kind, x: at[0], y: at[1], locationId: made.id };
  if (kind === "house") return house ? { ...house, id: pinId, locationId: made.id } : null;
  if (!landmark) return null;
  return { id: pinId, kind: landmark, x: at[0], y: at[1], locationId: made.id, ...(angle !== undefined && { angle }) };
}

/** The made places a Keep writes: those whose pin the recipe still holds. */
export function placesToMake(made: readonly MadePlace[], recipePins: readonly Pin[]): MadePlace[] {
  const pinned = new Set(recipePins.map((pin) => pin.locationId));
  return made.filter((place) => pinned.has(place.id));
}

/**
 * The district the spot stands in, when exactly one district place is pinned inside the drawn ring around it;
 * otherwise the settlement. A drawn district is a shape and a label: only a pin ties an Atlas place to it.
 */
export function parentFor(
  at: Point,
  settlementId: string,
  districts: readonly DrawnDistrict[],
  childDistricts: readonly { id: string; at: Point }[],
): string {
  const found = new Set<string>();
  for (const { ring } of districts) {
    if (!pointInRing(ring, at[0], at[1])) continue;
    const inside = childDistricts.filter((child) => pointInRing(ring, child.at[0], child.at[1]));
    if (inside.length === 1) found.add(inside[0].id);
  }
  const [only, ...others] = found;
  return only !== undefined && others.length === 0 ? only : settlementId;
}

const NAME_STAGE = stage("place-name");

/** A free die: the same type and seed always give the same name. */
export function rollPlaceName(type: MadePlaceType, seed: number): string {
  const { pattern, a, b } = PLACE_NAME_PARTS[type];
  return pattern
    .replace("{a}", a[randInt(seed, NAME_STAGE, 0, 0, a.length)])
    .replace("{b}", b[randInt(seed, NAME_STAGE, 1, 0, b.length)]);
}

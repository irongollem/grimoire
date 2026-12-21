import type { LocationType } from "@/types/location.types";

/**
 * The type a new place inside `parent` most likely is (#1460, frame 25: "Building" inside a town). A suggestion
 * for the type picker, never a rule; `Record` keeps it total, so a new location type fails to compile until placed.
 */
const BELOW: Record<LocationType, LocationType> = {
  world: "continent",
  plane: "region",
  continent: "region",
  region: "town",
  country: "town",
  wilderness: "wilds",
  city: "building",
  town: "building",
  village: "building",
  district: "building",
  building: "room",
  dungeon: "room",
  store: "room",
  tavern: "room",
  inn: "room",
  wilds: "wilds",
  room: "room",
  grounds: "room",
  other: "building",
};

export const defaultChildType = (parent: LocationType): LocationType => BELOW[parent];

/*
 * The recipe a place starts from, before the DM touches a slider (#1456). Climate and terrain arrive already
 * inherited from the places above.
 */
import { hash32, stage } from "@/mapwright/lib/hash";
import {
  DEFAULT_HAND,
  DEFAULT_PAINT,
  DEFAULT_POPULATION,
  DEFAULT_SLIDER,
  type TownMapRecipe,
} from "@/mapwright/public/placeRecipe";
import type { Climate, Terrain } from "@/types/calendar.types";
import type { LocationType } from "@/types/location.types";

const PLACE_SEED = stage("place.seed");

const POPULATIONS: Partial<Record<LocationType, number>> = { village: 600, town: 2800, city: 12000 };

const LUSH = 0.75;
const BARE = 0.15;

export interface StartingPlace {
  id: string;
  locationType: LocationType;
  /** The settlement a district belongs to; null when nothing above it is one. */
  settlementAncestorType: LocationType | null;
  climate: Climate | null;
  terrain: Terrain | null;
}

function greeneryFor(climate: Climate | null, terrain: Terrain | null): number {
  // Dry and frozen outrank wooded: a polar forest is still thin.
  if (terrain === "desert" || climate === "arid" || climate === "polar") return BARE;
  return terrain === "forest" || terrain === "wetland" ? LUSH : DEFAULT_SLIDER;
}

export function startingRecipe(place: StartingPlace): TownMapRecipe {
  const { id, locationType, settlementAncestorType, climate, terrain } = place;
  const sizedBy = locationType === "district" ? settlementAncestorType : locationType;
  const dry = terrain === "desert" || climate === "arid";
  return {
    maker: "town",
    hand: DEFAULT_HAND,
    paint: DEFAULT_PAINT,
    town: {
      seed: hash32(stage(id), PLACE_SEED, 0, 0),
      strokes: [],
      pins: [],
      population: (sizedBy && POPULATIONS[sizedBy]) || DEFAULT_POPULATION,
      order: null,
      sprawl: DEFAULT_SLIDER,
      fortification: DEFAULT_SLIDER,
      greenery: greeneryFor(climate, terrain),
      locks: [],
      ...(dry && { site: { rivers: [] } }),
    },
  };
}

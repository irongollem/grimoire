/** The nine biomes a human culture is picked by. */
export const BIOMES = ["coast", "forest", "hills", "mountain", "desert", "cold", "swamp", "city", "grassland"] as const;
export type Biome = (typeof BIOMES)[number];

/** The four eras the Familiar can set; never stored on the campaign. */
export const ERAS = ["ancient", "classical", "early medieval", "late medieval"] as const;
export type Era = (typeof ERAS)[number];
/** The era used until the DM picks another. */
export const DEFAULT_ERA: Era = "late medieval";

/** Place kinds that are settlements: they read as a city whatever the land around them. */
const SETTLEMENT_TYPES: ReadonlySet<string> = new Set(["city", "town", "village", "district"]);

const TERRAIN_BIOME: Readonly<Record<string, Biome>> = {
  mountains: "mountain",
  hills: "hills",
  forest: "forest",
  plains: "grassland",
  coast: "coast",
  wetland: "swamp",
  desert: "desert",
};

/** The biome a place reads as, from its type, terrain and climate; null when they say nothing. A settlement is a city; mountains stay mountain; polar climate is cold; cold climate over plains or no terrain is cold; arid with no terrain is desert. */
export function biomeOfPlace(place: {
  terrain: string | null;
  climate: string | null;
  locationType: string | null;
}): Biome | null {
  const { terrain, climate, locationType } = place;
  if (locationType && SETTLEMENT_TYPES.has(locationType)) return "city";
  if (terrain === "mountains") return "mountain";
  if (climate === "polar") return "cold";
  if (climate === "cold" && (terrain === null || terrain === "plains")) return "cold";
  if (terrain && terrain in TERRAIN_BIOME) return TERRAIN_BIOME[terrain];
  if (climate === "arid" && terrain === null) return "desert";
  return null;
}

import type { Biome } from "./biome";
import type { Era } from "./eras";
import { ERAS } from "./eras";

const C = "grimoire_names_";
const COASTAL = `${C}coastal`;
const WEALD = `${C}old_weald`;
const HIGHCAIRN = `${C}highcairn`;
const SANDREACH = `${C}sandreach`;
const RIMEHOLT = `${C}rimeholt`;

/** Which library culture a human gets, by biome (rows) and era (ancient, classical, early medieval, late medieval). */
export const HUMAN_GRID: Readonly<Record<Biome, readonly [string, string, string, string]>> = {
  coast: [COASTAL, COASTAL, COASTAL, COASTAL],
  forest: [WEALD, WEALD, WEALD, WEALD],
  hills: [WEALD, WEALD, WEALD, HIGHCAIRN],
  mountain: [HIGHCAIRN, HIGHCAIRN, HIGHCAIRN, HIGHCAIRN],
  desert: [SANDREACH, SANDREACH, SANDREACH, SANDREACH],
  cold: [RIMEHOLT, RIMEHOLT, RIMEHOLT, RIMEHOLT],
  swamp: [WEALD, WEALD, WEALD, COASTAL],
  city: [WEALD, SANDREACH, COASTAL, COASTAL],
  grassland: [WEALD, SANDREACH, RIMEHOLT, WEALD],
};

/** The library culture id of a human in a biome and era. */
export function humanCulture(biome: Biome, era: Era): string {
  return HUMAN_GRID[biome][ERAS.indexOf(era)];
}


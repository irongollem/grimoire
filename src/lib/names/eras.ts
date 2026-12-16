// The eras a name is picked by (#1449). Apart from `biome.ts` because the Familiar's store reads them at boot, and the
// biome reader (with the wilderness habitats it maps to) has no business in every account's first load.

/** The four eras the Familiar can set; never stored on the campaign. */
export const ERAS = ["ancient", "classical", "early medieval", "late medieval"] as const;
export type Era = (typeof ERAS)[number];
/** The era used until the DM picks another. */
export const DEFAULT_ERA: Era = "late medieval";

/*
 * The parts of a land's drawing that come in the next round (#1456, story 10, I2): what stands on the ground, the
 * settlements, the roads, and the lettering of places. Each is a named seam `buildLandScene` already calls at its
 * place in the painter's order, so the next story fills a function and moves nothing. They draw nothing yet.
 */
import type { LandLabelPart, LandPart } from "@/mapwright/lib/ink/land/landTypes";

/** I2: mountain, hill, wood and desert stamps from `grid.ridge`, `grid.cover` and `grid.biome`, drawn under the rivers. */
export const landStamps: LandPart = () => {};

/** I2: the roads (`model.roads` at `growth`: a track is dotted, a road a line, a highway two). */
export const landRoads: LandPart = () => {};

/** I2: the towns and cities (`model.settlements` born by `growth`), passes and ruins. */
export const landSettlements: LandPart = () => {};

/** I2: the names of realms, rivers, seas, ranges and places; the realm names only where the zoning is not "off". */
export const landLabels: LandLabelPart = () => ({ placed: [], dropped: [] });

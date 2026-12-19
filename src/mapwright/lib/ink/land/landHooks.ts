/*
 * The parts of a land's drawing that `buildLandScene` calls at their place in the painter's order: what stands on the
 * ground, the roads, the places, and the lettering of names.
 */
import { drawRoads } from "@/mapwright/lib/ink/land/landRoads";
import { drawTracks } from "@/mapwright/lib/ink/land/landRegion";
import { drawSettlements } from "@/mapwright/lib/ink/land/landSettlements";
import type { LandPart } from "@/mapwright/lib/ink/land/landTypes";

export { landStamps } from "@/mapwright/lib/ink/land/landStamps";

/** The roads (`model.roads` at `growth`: a track is dotted, a road a line, a highway two), and the region's tracks. */
export const landRoads: LandPart = (draw, sink) => {
  drawRoads(draw, sink);
  drawTracks(draw, sink);
};

/** The places (`model.settlements` born by `growth`), passes, ruins and the region's hamlets. */
export const landSettlements: LandPart = drawSettlements;

export { landLabels } from "@/mapwright/lib/ink/land/landLabels";

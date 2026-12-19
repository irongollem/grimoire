/*
 * The sentence under a place's name on the title plate (#1456 story 16). One function, so the scene and any screen
 * that prints the plate agree. `caps` is the printed hand's heading style; a written hand says it as a sentence.
 */
import type { Decline, DeclineCause } from "@/mapwright/public/ink";
import type { TownBand } from "@/mapwright/public/town";

export interface PlateFacts {
  band: TownBand | "land";
  /** Already grouped and counted, "2,230 souls". */
  souls: string;
  decline?: Decline;
  cause?: DeclineCause;
}

export function plateSentence(facts: PlateFacts, caps: boolean): string {
  const { band, souls, decline, cause } = facts;
  if (band === "land") return caps ? "Land  ·  its realms, roads and rivers" : "A land of realms, roads and rivers";
  const head = band.slice(0, 1).toUpperCase() + band.slice(1);
  if (cause === "frost" && decline && decline !== "none") {
    if (decline === "ruined") return `Ruins of a ${band} in the frost`;
    if (decline === "abandoned") return `${head} abandoned to the frost`;
    return caps ? `${head} in the grip of frost  ·  about ${souls}` : `${head} in the grip of frost, about ${souls}`;
  }
  if (decline === "ruined") return `Ruins of a ${band}`;
  if (decline === "abandoned") return `Abandoned ${band}`;
  if (decline === "waning") return caps ? `${head}  ·  about ${souls}` : `${head} of about ${souls}`;
  return caps ? `${head}  ·  ${souls}` : `${head} of ${souls}`;
}

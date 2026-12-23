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

/** What a land's plate says of a cause. */
const LAND_HARM: Record<DeclineCause, { caps: string; written: string }> = {
  frost: { caps: "Land  ·  in the grip of frost", written: "A land in the grip of frost" },
  fire: { caps: "Land  ·  scarred by fire", written: "A land scarred by fire" },
  flood: { caps: "Land  ·  its valleys in flood", written: "A land with its valleys in flood" },
};

/** A town's lines under fire or flood: how the place is described while it wanes, and the whole line after that. */
const TOWN_HARM = {
  fire: { waning: "scarred by fire", ruined: "Burned ruins of a", abandoned: "lost to fire" },
  flood: { waning: "in flood", ruined: "Drowned ruins of a", abandoned: "lost to the water" },
} as const;

export function plateSentence(facts: PlateFacts, caps: boolean): string {
  const { band, souls, decline, cause } = facts;
  if (band === "land") {
    const harm = cause && decline && decline !== "none" ? LAND_HARM[cause] : undefined;
    if (harm) return caps ? harm.caps : harm.written;
    return caps ? "Land  ·  its realms, roads and rivers" : "A land of realms, roads and rivers";
  }
  const head = band.slice(0, 1).toUpperCase() + band.slice(1);
  if (cause === "frost" && decline && decline !== "none") {
    if (decline === "ruined") return `Ruins of a ${band} in the frost`;
    if (decline === "abandoned") return `${head} abandoned to the frost`;
    return caps ? `${head} in the grip of frost  ·  about ${souls}` : `${head} in the grip of frost, about ${souls}`;
  }
  if ((cause === "fire" || cause === "flood") && decline && decline !== "none") {
    const harm = TOWN_HARM[cause];
    if (decline === "ruined") return `${harm.ruined} ${band}`;
    if (decline === "abandoned") return `${head} ${harm.abandoned}`;
    return caps ? `${head} ${harm.waning}  ·  about ${souls}` : `${head} ${harm.waning}, about ${souls}`;
  }
  if (decline === "ruined") return `Ruins of a ${band}`;
  if (decline === "abandoned") return `Abandoned ${band}`;
  if (decline === "waning") return caps ? `${head}  ·  about ${souls}` : `${head} of about ${souls}`;
  return caps ? `${head}  ·  ${souls}` : `${head} of ${souls}`;
}

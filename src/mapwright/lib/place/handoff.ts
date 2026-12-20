/*
 * The handoff as the town's recipe holds it (decision 12). `town.site` and `town.land` are a snapshot of the land as
 * it read at the last Keep: the town, and any window on it, draws from them and never looks up at the land. Only
 * "Roll a map" reads the land again. A town the DM cut loose says so, and takes nothing.
 */
import { hash32, stage } from "@/mapwright/lib/hash";
import type { TownHandoff } from "@/mapwright/lib/land/handoff";
import type { TownMapRecipe } from "@/mapwright/public/placeRecipe";
import type { TownSite } from "@/mapwright/public/town";
import type { Seed } from "@/mapwright/public/types";

const HANDOFF_SEED = stage("place.handoff");

/** The seed of a town first rolled inside a land: the same land and place give the same town. */
export function handoffSeed(landSeed: Seed, placeId: string): Seed {
  return hash32(landSeed, HANDOFF_SEED, stage(placeId), 0);
}

/** The recipe as the land shapes it now; what the DM set stays, and a town cut loose is left as it is. */
export function followLand(recipe: TownMapRecipe, handoff: TownHandoff): TownMapRecipe {
  if (recipe.handoff === "loose") return recipe;
  const { site, land: _land, ...town } = recipe.town;
  // The name is the town's own; the land knows nothing about it.
  return { ...recipe, town: { ...town, site: { ...handoff.site, ...(site?.name && { name: site.name }) }, land: handoff.land } };
}

/** Cut from the land: the town goes back to the ground its own place proposes (`own`). */
export function cutLoose(recipe: TownMapRecipe, own: TownMapRecipe): TownMapRecipe {
  const { site: _site, land: _land, ...town } = recipe.town;
  const { site, land } = own.town;
  return { ...recipe, handoff: "loose", town: { ...town, ...(site && { site }), ...(land && { land }) } };
}

/** Whether two recipes stand on the same ground, so that a kept town can say its land has changed. */
export function sameGround(a: TownMapRecipe, b: TownMapRecipe): boolean {
  const ground = ({ town }: TownMapRecipe) => {
    const { name: _name, ...site } = town.site ?? {};
    return JSON.stringify([site, town.land ?? {}]);
  };
  return ground(a) === ground(b);
}

const COMPASS = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"];
/** North first, then clockwise, so the line reads the same way whatever order the roads came in. */
const CLOCKWISE = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

const compass = (bearing: number) => COMPASS[((Math.round(bearing / (Math.PI / 4)) % 8) + 8) % 8];

function listed(words: readonly string[]): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** "Shaped by Oakmere: the Wend, roads from the north and east." */
export function shapedLine(host: string, site: TownSite | undefined, onWater: boolean): string {
  const parts: string[] = [];
  const river = site?.rivers?.[0];
  if (river) parts.push(river.name ? `the ${river.name.replace(/^(River|The) /, "")}` : "a river");
  if (onWater) parts.push("the shore");
  const from = [...new Set((site?.roads ?? []).map((road) => compass(road.bearing)))].sort((a, b) => CLOCKWISE.indexOf(a) - CLOCKWISE.indexOf(b));
  if (from.length > 0) parts.push(`${from.length === 1 ? "a road" : "roads"} from the ${listed(from)}`);
  return `Shaped by ${host}: ${parts.join(", ") || "its ground"}.`;
}

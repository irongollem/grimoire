/*
 * Whether a place's painting still shows its plan (#1456, M3d). The key covers everything stored that changes the
 * drawn sheet, and nothing else.
 */
import { stableJson } from "@/mapwright/lib/stableJson";
import { nameKey, nameKeys } from "@/mapwright/public/nameKey";
import type { LandRecipe } from "@/mapwright/public/land";
import { parseMapRecipe, storedRecipe, type LandMapRecipe, type MapRecipe, type TownMapRecipe } from "@/mapwright/public/placeRecipe";
import type { TownRecipe } from "@/mapwright/public/town";
import type { Pin, View } from "@/mapwright/public/types";
import { screenUnits, type ScreenUnits } from "@/mapwright/lib/place/units";
import type { Location } from "@/types/location.types";

export type { Painted } from "@/mapwright/public/paintedShape";

/*
 * True: part of the plan. Every field must be listed, so a new one fails the typecheck until someone says which.
 * Left out: snapshots of the kept picture (`printed`, `keptView`, `painted`); `handoff`, which shows in the site
 * it changes; and `founded`, `growth` and `declineSince`, which only move the year looked at, never today's sheet.
 */
const TOWN: Record<keyof TownMapRecipe, boolean> = {
  maker: true,
  hand: true,
  paint: true,
  mood: true,
  culture: true,
  decline: true,
  declineCause: true,
  founded: false,
  growth: false,
  declineSince: false,
  town: true,
  handoff: false,
  printed: false,
  keptView: false,
  painted: false,
  scars: true,
};
const TOWN_MODEL: Record<keyof TownRecipe, boolean> = {
  seed: true,
  strokes: true,
  pins: true,
  population: true,
  order: true,
  sprawl: true,
  fortification: true,
  greenery: true,
  locks: true,
  drawn: true,
  site: true,
  land: true,
  names: true,
};
const LAND: Record<keyof LandMapRecipe, boolean> = {
  maker: true,
  hand: true,
  paint: true,
  mood: true,
  culture: true,
  zoning: true,
  decline: true,
  declineCause: true,
  land: true,
  printed: false,
  keptView: false,
  painted: false,
};
const LAND_MODEL: Record<keyof LandRecipe, boolean> = {
  seed: true,
  strokes: true,
  pins: true,
  landmass: true,
  broken: true,
  climate: true,
  // The year slider: a kept sheet always shows today.
  growth: false,
  settled: true,
  rugged: true,
  wet: true,
  wooded: true,
  realms: true,
  contested: true,
  holds: true,
  edits: true,
};

/** Only the listed fields, so a stamp such as `keptAs` falls out with them. */
function planned<T extends object>(of: T, fields: Record<keyof T, boolean>) {
  return Object.fromEntries(Object.entries(of).filter(([key]) => fields[key as keyof T] === true));
}

/**
 * Which place a pin stands for is not on the painting, but whether it stands for one is: a linked landmark or
 * settlement gets no generated name (`unnamedPlaces`, `land/settle.ts`).
 */
const unnamed = ({ locationId, ...pin }: Pin) => ({ ...pin, linked: Boolean(locationId) });

/** FNV-1a over the UTF-16 code units, from a given start. */
function fnv(text: string, start: number): string {
  let h = start;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** What the sheet letters that the recipe does not hold: the scale bar's unit and the title plate's name. */
export interface Lettering {
  units: ScreenUnits;
  title: string;
}

/** A place's lettering as its row holds it. */
export const letteringOf = (place: Pick<Location, "name" | "map_scale">): Lettering => ({ units: screenUnits(place.map_scale), title: place.name });

/** 16 hex characters that are equal for two recipes, lettered alike, drawing the same sheet. */
export function planKey(recipe: MapRecipe, { units, title }: Lettering): string {
  // Through the parser, so a recipe on the screen and the same one read back from its row cannot differ.
  const read = storedRecipe(parseMapRecipe(recipe) ?? recipe);
  const plan =
    read.maker === "town"
      ? {
          ...planned(read, TOWN),
          // A cut's pin only says where a battle map was taken from: it is not drawn (`inkJobs`).
          town: { ...planned(read.town, TOWN_MODEL), pins: read.town.pins.filter((pin) => pin.kind !== "cut").map(unnamed) },
        }
      : { ...planned(read, LAND), land: { ...planned(read.land, LAND_MODEL), pins: read.land.pins.map(unnamed) } };
  const text = stableJson({ ...plan, units, title });
  return fnv(text, 0x811c9dc5) + fnv(text, 0x01000193);
}

/** Whether two kept views frame the same ground, so that pins on one sit on the other. */
export function sameView(a: View, b: View): boolean {
  return a.cx === b.cx && a.cy === b.cy && a.width === b.width;
}

/** What a place's row says of its painting. */
export function paintingState(
  place: Pick<Location, "name" | "map_scale" | "map_recipe">,
  beneath: readonly string[] = [],
): "none" | "current" | "stale" {
  const recipe = parseMapRecipe(place.map_recipe);
  if (!recipe?.painted) return "none";
  // A place beneath now called by a name on the picture would be left off a redraw (`namesBeneath`, unlettered).
  const hidden = nameKeys(beneath);
  const lettersOne = !!recipe.printed?.some((name) => hidden.has(nameKey(name)));
  return !lettersOne && recipe.painted.plan === planKey(recipe, letteringOf(place)) ? "current" : "stale";
}

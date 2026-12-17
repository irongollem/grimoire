/*
 * What a place keeps of a generated map (#1456): the recipe in `locations.map_recipe`, never the picture alone.
 */
import { tierOf } from "@/lib/locations/tiers";
import { HANDS, PAINTS, type Hand, type Paint } from "@/mapwright/public/ink";
import { TOWN_PIN_KINDS, type TownLock, type TownRecipe, type TownSite } from "@/mapwright/public/town";
import { TOWN_STROKES, type Pin, type Point, type Stroke } from "@/mapwright/public/types";
import type { Location, LocationType } from "@/types/location.types";

export interface TownMapRecipe {
  maker: "town";
  hand: Hand;
  paint: Paint;
  town: TownRecipe;
}
export type PlaceRecipe = TownMapRecipe;

export const DEFAULT_HAND: Hand = "surveyor";
export const DEFAULT_PAINT: Paint = "watercolour";
export const DEFAULT_SLIDER = 0.5;
export const DEFAULT_POPULATION = 2800;

type Fields = Record<string, unknown>;

function isObject(v: unknown): v is Fields {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isPoint(v: unknown): v is Point {
  return Array.isArray(v) && v.length === 2 && isNumber(v[0]) && isNumber(v[1]);
}

function isOneOf<T extends string>(v: unknown, list: readonly T[]): v is T {
  return (list as readonly unknown[]).includes(v);
}

function listOf<T>(v: unknown, is: (item: unknown) => item is T): T[] {
  return Array.isArray(v) ? v.filter(is) : [];
}

function isStroke(v: unknown): v is Stroke<TownRecipe["strokes"][number]["kind"]> {
  return (
    isObject(v) &&
    typeof v.id === "string" &&
    isOneOf(v.kind, TOWN_STROKES) &&
    isNumber(v.radius) &&
    Array.isArray(v.paths) &&
    v.paths.every((path) => Array.isArray(path) && path.every(isPoint))
  );
}

function isPin(v: unknown): v is Pin<TownRecipe["pins"][number]["kind"]> {
  return isObject(v) && typeof v.id === "string" && isOneOf(v.kind, TOWN_PIN_KINDS) && isNumber(v.x) && isNumber(v.y);
}

// A lock is machine-written and deep; the outline and the lists the generator walks are what is checked.
function isLock(v: unknown): v is TownLock {
  if (!isObject(v) || typeof v.id !== "string" || !Array.isArray(v.ring) || !v.ring.every(isPoint)) return false;
  const lists = ["roads", "lots", "buildings", "landmarks", "squares", "trees", "walls"];
  return lists.every((key) => Array.isArray(v[key])) && isObject(v.names);
}

type River = NonNullable<TownSite["rivers"]>[number];
type SiteRoad = NonNullable<TownSite["roads"]>[number];

function isRiver(v: unknown): v is River {
  return isObject(v) && isPoint(v.enter) && isPoint(v.leave) && isNumber(v.width);
}

function isSiteRoad(v: unknown): v is SiteRoad {
  return isObject(v) && isNumber(v.bearing);
}

function parseSite(raw: unknown): TownSite | undefined {
  if (!isObject(raw)) return undefined;
  const site: TownSite = {};
  // An empty list is a statement (no river), so it is kept apart from an absent one.
  if (Array.isArray(raw.rivers)) site.rivers = raw.rivers.filter(isRiver);
  if (Array.isArray(raw.roads)) site.roads = raw.roads.filter(isSiteRoad);
  if (isObject(raw.coast) && Array.isArray(raw.coast.points)) site.coast = { points: raw.coast.points.filter(isPoint) };
  if (typeof raw.name === "string") site.name = raw.name;
  return site;
}

function parseNames(raw: unknown): Record<string, string> | undefined {
  if (!isObject(raw)) return undefined;
  return Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === "string"));
}

/** A `locations.map_recipe` value, or null when it is absent or not a map this app can draw again. */
export function parsePlaceRecipe(raw: unknown): PlaceRecipe | null {
  if (!isObject(raw) || raw.maker !== "town" || !isObject(raw.town)) return null;
  const town = raw.town;
  if (!isNumber(town.seed)) return null;
  const slider = (v: unknown) => (isNumber(v) ? v : DEFAULT_SLIDER);
  const site = parseSite(town.site);
  const names = parseNames(town.names);
  return {
    maker: "town",
    hand: isOneOf(raw.hand, HANDS) ? raw.hand : DEFAULT_HAND,
    paint: isOneOf(raw.paint, PAINTS) ? raw.paint : DEFAULT_PAINT,
    town: {
      seed: town.seed,
      strokes: listOf(town.strokes, isStroke),
      pins: listOf(town.pins, isPin),
      population: isNumber(town.population) && town.population > 0 ? town.population : DEFAULT_POPULATION,
      order: isNumber(town.order) ? town.order : null,
      sprawl: slider(town.sprawl),
      fortification: slider(town.fortification),
      greenery: slider(town.greenery),
      locks: listOf(town.locks, isLock),
      ...(site && { site }),
      ...(names && { names }),
    },
  };
}

/** The recipe as it is written: the town's name is `locations.name`, so the site does not carry a copy. */
export function storedRecipe(recipe: PlaceRecipe): PlaceRecipe {
  const { site, ...town } = recipe.town;
  if (site?.name === undefined) return recipe;
  const { name: _name, ...rest } = site;
  return { ...recipe, town: Object.keys(rest).length > 0 ? { ...town, site: rest } : town };
}

/**
 * The stored recipe with its pins' places renamed, for a campaign copy or restore. A place with no counterpart
 * loses the link and keeps the pin. Anything that is not a town recipe passes through untouched.
 */
export function mapRecipePlaces(raw: unknown, to: (id: string) => string | null): unknown {
  if (!isObject(raw) || raw.maker !== "town" || !isObject(raw.town) || !Array.isArray(raw.town.pins)) return raw;
  const pins = raw.town.pins.map((pin: unknown) => {
    if (!isObject(pin) || typeof pin.locationId !== "string") return pin;
    const { locationId, ...rest } = pin;
    const next = to(locationId);
    return next === null ? rest : { ...rest, locationId: next };
  });
  return { ...raw, town: { ...raw.town, pins } };
}

/** Which generator draws a place of this type, or null when none does. */
export function generatorFor(type: LocationType): "town" | null {
  const tier = tierOf(type);
  return tier === "settlement" || tier === "district" ? "town" : null;
}

/** Whether a place is offered a generated map: a type a generator draws, and no battle map, Drawing or Plan to lose. */
export function offersGeneratedMap(
  place: Pick<Location, "location_type" | "is_battle_map" | "map_layer_url" | "source_map_id" | "plan_size">,
): boolean {
  if (generatorFor(place.location_type) === null || place.is_battle_map) return false;
  return place.map_layer_url === null && place.source_map_id === null && place.plan_size === null;
}

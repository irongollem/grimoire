/*
 * What a place keeps of a generated map (#1456): the recipe in `locations.map_recipe`, never the picture alone.
 */
import { tierOf } from "@/lib/locations/tiers";
import { GROWTHS, type Growth } from "@/mapwright/lib/townYears";
import { MAX_SOULS, MIN_SOULS, clamp } from "@/mapwright/lib/town/params";
import {
  CULTURES,
  DECLINES,
  DECLINE_CAUSES,
  type DeclineCause,
  DEFAULT_CULTURE,
  DEFAULT_DECLINE,
  DEFAULT_MOOD,
  DEFAULT_HAND,
  PICKED_HANDS,
  LIGHTS,
  PAINTS,
  SEASONS,
  WATER_KINDS,
  type Culture,
  type Decline,
  type PickedHand,
  type Mood,
  type Paint,
} from "@/mapwright/public/ink";
import { parseDrawn } from "@/mapwright/public/drawnShape";
import { parseHouse } from "@/mapwright/public/houseShape";
import { parseLandMapRecipe, type LandMapRecipe } from "@/mapwright/public/landRecipe";
import { parsePrinted } from "@/mapwright/public/nameKey";
import { parsePainted, type Painted } from "@/mapwright/public/paintedShape";
import { parseWindow, type WindowRecipe } from "@/mapwright/public/windowRecipe";
import { MAX_COORD, MAX_TEXT, isCoord, isLock, isNumber, isPoint, isText } from "@/mapwright/public/lockShape";
import {
  MAX_PATHS,
  MAX_PATH_POINTS,
  MAX_RECIPE_STROKE_POINTS,
  MAX_STROKE_POINTS,
  MAX_STROKE_RADIUS,
  MAX_STROKES,
} from "@/mapwright/public/strokeLimits";
import { TOWN_PIN_KINDS, type TownLand, type TownRecipe, type TownSite } from "@/mapwright/public/town";
import { TOWN_SCARS, TOWN_STROKES, type PaintKind, type Pin, type Scar, type Stroke, type View } from "@/mapwright/public/types";
import type { Location, LocationType } from "@/types/location.types";

export interface TownMapRecipe {
  maker: "town";
  hand: PickedHand;
  paint: Paint;
  /** The light, the season and the water: a finish like the paint, never part of the model. */
  mood: Mood;
  /** Who built the town: its lettering, frame and buildings. A word on screen, never part of the model. */
  culture: Culture;
  /** How far the place has fallen: ruins drawn over the same town. A finish, never part of the model. */
  decline: Decline;
  /**
   * Why it fell (`DECLINE_CAUSES`): absent is no cause, the plain decline. Only waning, ruined and abandoned take one;
   * with decline none it is kept but draws nothing. A finish, never part of the model.
   */
  declineCause?: DeclineCause;
  /**
   * The year on the map (decision 5): when the town was founded, how it grew, and when its decline began. Each is
   * absent until the DM says; the year looked at is never stored.
   */
  founded?: number;
  growth?: Growth;
  declineSince?: number;
  town: TownRecipe;
  /**
   * The DM cut this town from the land above it (decision 12): it takes nothing from the land again. Absent, the
   * next "Roll a map" reads the land, and `town.site` and `town.land` are its snapshot of the last Keep.
   */
  handoff?: "loose";
  /**
   * A snapshot: the names lettered on the kept picture (#1460), for telling the DM a hidden place is named on it.
   * Absent on a picture kept before it was recorded.
   */
  printed?: string[];
  /**
   * A snapshot: the view the kept picture was drawn with. The pins in `map_pins` are fractions of that picture,
   * and a later generator may frame the same recipe differently.
   */
  keptView?: View;
  /** A snapshot: the AI painting on the kept picture (`Painted`). Absent when the picture is the drawn map. */
  painted?: Painted;
  /**
   * Quarters the DM painted burned or flooded (M3b): ink only, so they sit beside `town` and never in its strokes,
   * and growing the town cannot see them. Absent when nothing is painted.
   */
  scars?: Scar[];
}
export type PlaceRecipe = TownMapRecipe;

export { parseLandMapRecipe, type LandMapRecipe };
/** Whatever `locations.map_recipe` can hold: the maker says which. */
export type MapRecipe = PlaceRecipe | LandMapRecipe;

export const DEFAULT_PAINT: Paint = "watercolour";
export const DEFAULT_SLIDER = 0.5;
export const DEFAULT_POPULATION = 2800;

// Bounds no DM meets, so that a recipe from an import or a hand-edited file cannot hang or exhaust the generator.
const MAX_SEED = 4_294_967_295;
const MAX_PINS = 500;
const MAX_LOCKS = 5_000;
const MAX_RIVERS = 8;
const MAX_RIVER_WIDTH = 500;
const MAX_ROADS = 32;
const MAX_COAST_POINTS = 200;
const MIN_SEA_DISTANCE = 150;
const MAX_NAMES = 2_000;
const MAX_YEAR = 1_000_000;
/** Any angle, however many turns it was written with. */
const MAX_BEARING = 100;

type Fields = Record<string, unknown>;

function isObject(v: unknown): v is Fields {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isOneOf<T extends string>(v: unknown, list: readonly T[]): v is T {
  return (list as readonly unknown[]).includes(v);
}

const isYear = (v: unknown): v is number => Number.isInteger(v) && Math.abs(v as number) <= MAX_YEAR;

function listOf<T>(v: unknown, is: (item: unknown) => item is T, max: number): T[] {
  return Array.isArray(v) ? v.filter(is).slice(0, max) : [];
}

const isRadius = (v: unknown, max: number): v is number => isNumber(v) && v > 0 && v <= max;

function isStroke<K extends PaintKind>(v: unknown, kinds: readonly K[]): v is Stroke<K> {
  return (
    isObject(v) &&
    isText(v.id) &&
    isOneOf(v.kind, kinds) &&
    isRadius(v.radius, MAX_STROKE_RADIUS) &&
    Array.isArray(v.paths) &&
    v.paths.length <= MAX_PATHS &&
    v.paths.every((path) => Array.isArray(path) && path.length <= MAX_PATH_POINTS && path.every(isPoint)) &&
    v.paths.reduce((sum: number, path: unknown[]) => sum + path.length, 0) <= MAX_STROKE_POINTS
  );
}

/** Strokes in order until their points together reach the budget. */
function parseStrokes<K extends PaintKind>(raw: unknown, kinds: readonly K[]): Stroke<K>[] {
  let left = MAX_RECIPE_STROKE_POINTS;
  return listOf(raw, (v): v is Stroke<K> => isStroke(v, kinds), MAX_STROKES).filter((stroke) => {
    left -= stroke.paths.reduce((sum, path) => sum + path.length, 0);
    return left >= 0;
  });
}

function isPin(v: unknown): v is Pin<TownRecipe["pins"][number]["kind"]> {
  return isObject(v) && isText(v.id) && isOneOf(v.kind, TOWN_PIN_KINDS) && isCoord(v.x) && isCoord(v.y);
}

/**
 * A pin as it is kept. A "house" pin is its house and nothing else, so one whose house is not whole is dropped
 * (the place's own `map_pins` row still shows it); every other pin is as written, with a stray `house` taken off. A
 * house is keyed by its pin's id, so a second house pin on an id is dropped too. `angle` is kept on landmark pins only.
 */
function parsePins(raw: unknown): Pin<TownRecipe["pins"][number]["kind"]>[] {
  const seen = new Set<string>();
  return listOf(raw, isPin, MAX_PINS).flatMap((pin) => {
    const { house: held, angle, ...rest } = pin;
    if (pin.kind === "house") {
      const house = seen.has(pin.id) ? undefined : parseHouse(held);
      if (!house) return [];
      seen.add(pin.id);
      return [{ ...rest, house }];
    }
    const faces = isNumber(angle) && Math.abs(angle) <= MAX_BEARING && pin.kind !== "place" && pin.kind !== "market" && pin.kind !== "gate" && pin.kind !== "cut";
    return [faces ? { ...rest, angle } : rest];
  });
}

type River = NonNullable<TownSite["rivers"]>[number];
type SiteRoad = NonNullable<TownSite["roads"]>[number];

function isRiver(v: unknown): v is River {
  return isObject(v) && isPoint(v.enter) && isPoint(v.leave) && (v.via === undefined || isPoint(v.via)) && isRadius(v.width, MAX_RIVER_WIDTH);
}

function isSiteRoad(v: unknown): v is SiteRoad {
  return isObject(v) && isNumber(v.bearing) && Math.abs(v.bearing) <= MAX_BEARING;
}

function parseSite(raw: unknown): TownSite | undefined {
  if (!isObject(raw)) return undefined;
  const site: TownSite = {};
  // An empty list is a statement (no river), so it is kept apart from an absent one.
  if (Array.isArray(raw.rivers)) site.rivers = listOf(raw.rivers, isRiver, MAX_RIVERS);
  if (Array.isArray(raw.roads)) site.roads = listOf(raw.roads, isSiteRoad, MAX_ROADS);
  if (isObject(raw.coast) && Array.isArray(raw.coast.points)) site.coast = { points: listOf(raw.coast.points, isPoint, MAX_COAST_POINTS) };
  if (typeof raw.name === "string") site.name = raw.name.slice(0, MAX_TEXT);
  return site;
}

const LAND_FORMS = ["lowland", "hills", "mountains"] as const;

function parseLand(raw: unknown): TownLand | undefined {
  if (!isObject(raw)) return undefined;
  const land: TownLand = {};
  if (isOneOf(raw.form, LAND_FORMS)) land.form = raw.form;
  if (isNumber(raw.wet)) land.wet = Math.min(1, Math.max(0, raw.wet));
  // An empty sea is a statement (a coast, on a side the seed picks), so it is kept.
  if (isObject(raw.sea)) {
    const { bearing, distance, lake } = raw.sea;
    land.sea = {
      ...(isNumber(bearing) && Math.abs(bearing) <= MAX_BEARING && { bearing }),
      ...(isNumber(distance) && { distance: clamp(distance, MIN_SEA_DISTANCE, MAX_COORD) }),
      ...((lake === "small" || lake === "great") && { lake }),
    };
  }
  return land;
}

function parseNames(raw: unknown): Record<string, string> | undefined {
  if (!isObject(raw)) return undefined;
  const texts = Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === "string" && e[1].trim() !== "");
  return Object.fromEntries(texts.slice(0, MAX_NAMES).map(([id, text]) => [id, text.slice(0, MAX_TEXT)]));
}

/** A `locations.map_recipe` value, or null when it is absent or not a map this app can draw again. */
/** Each field alone: a bad light keeps the season and the water. A recipe with no mood reads as the default. */
function parseMood(raw: unknown): Mood {
  const m = isObject(raw) ? raw : {};
  return {
    light: isOneOf(m.light, LIGHTS) ? m.light : DEFAULT_MOOD.light,
    season: isOneOf(m.season, SEASONS) ? m.season : DEFAULT_MOOD.season,
    water: isOneOf(m.water, WATER_KINDS) ? m.water : DEFAULT_MOOD.water,
  };
}

function parseView(raw: unknown): View | undefined {
  if (!isObject(raw) || !isCoord(raw.cx) || !isCoord(raw.cy) || !isNumber(raw.width) || raw.width <= 0) return undefined;
  return { cx: raw.cx, cy: raw.cy, width: raw.width };
}

export function parsePlaceRecipe(raw: unknown): PlaceRecipe | null {
  if (!isObject(raw) || raw.maker !== "town" || !isObject(raw.town)) return null;
  // A copy: the row may be a reactive proxy, which the drawing worker cannot be sent.
  const town = JSON.parse(JSON.stringify(raw.town)) as Fields;
  if (!isNumber(town.seed)) return null;
  const slider = (v: unknown) => (isNumber(v) ? clamp(v, 0, 1) : DEFAULT_SLIDER);
  const site = parseSite(town.site);
  const names = parseNames(town.names);
  const land = parseLand(town.land);
  const drawn = parseDrawn(town.drawn);
  const keptView = parseView(raw.keptView);
  const printed = parsePrinted(raw.printed);
  const painted = parsePainted(raw.painted);
  // Copied for the same reason as the town.
  const scars = Array.isArray(raw.scars) ? parseStrokes(JSON.parse(JSON.stringify(raw.scars)), TOWN_SCARS) : [];
  return {
    maker: "town",
    ...(printed && { printed }),
    ...(keptView && { keptView }),
    ...(painted && { painted }),
    ...(raw.handoff === "loose" && { handoff: "loose" as const }),
    hand: isOneOf(raw.hand, PICKED_HANDS) ? raw.hand : DEFAULT_HAND,
    paint: isOneOf(raw.paint, PAINTS) ? raw.paint : DEFAULT_PAINT,
    mood: parseMood(raw.mood),
    culture: isOneOf(raw.culture, CULTURES) ? raw.culture : DEFAULT_CULTURE,
    decline: isOneOf(raw.decline, DECLINES) ? raw.decline : DEFAULT_DECLINE,
    ...(isOneOf(raw.declineCause, DECLINE_CAUSES) && { declineCause: raw.declineCause }),
    ...(isYear(raw.founded) && { founded: raw.founded }),
    ...(isOneOf(raw.growth, GROWTHS) && { growth: raw.growth }),
    ...(isYear(raw.declineSince) && { declineSince: raw.declineSince }),
    ...(scars.length > 0 && { scars }),
    town: {
      seed: clamp(Math.trunc(town.seed), 0, MAX_SEED),
      strokes: parseStrokes(town.strokes, TOWN_STROKES),
      pins: parsePins(town.pins),
      population: isNumber(town.population) && town.population > 0 ? clamp(town.population, MIN_SOULS, MAX_SOULS) : DEFAULT_POPULATION,
      order: isNumber(town.order) ? clamp(town.order, 0, 1) : null,
      sprawl: slider(town.sprawl),
      fortification: slider(town.fortification),
      greenery: slider(town.greenery),
      locks: listOf(town.locks, isLock, MAX_LOCKS),
      ...(site && { site }),
      ...(land && { land }),
      ...(drawn && { drawn }),
      ...(names && { names }),
    },
  };
}

/** A `locations.map_recipe` value of either maker, or null. */
export function parseMapRecipe(raw: unknown): MapRecipe | null {
  return isObject(raw) && raw.maker === "land" ? parseLandMapRecipe(raw) : parsePlaceRecipe(raw);
}

export function recipePins(recipe: MapRecipe): readonly Pin[] {
  return recipe.maker === "town" ? recipe.town.pins : recipe.land.pins;
}

/** The recipe as it is written: a town's name is `locations.name`, so the site does not carry a copy. */
export function storedRecipe<R extends MapRecipe>(recipe: R): R {
  if (recipe.maker !== "town") return recipe;
  const { site, ...town } = (recipe as TownMapRecipe).town;
  if (site?.name === undefined) return recipe;
  const { name: _name, ...rest } = site;
  return { ...recipe, town: Object.keys(rest).length > 0 ? { ...town, site: rest } : town };
}

/** A picture's file name, by which a stamp tells which picture it was made of. */
export const pictureName = (url: string) => url.slice(url.lastIndexOf("/") + 1);

/**
 * The recipe as a write of a new picture sends it. The database drops a recipe that does not change while `map_url`
 * does (`locations_drop_stale_map_recipe`), so whatever keeps it (Keep, a later AI finish, a move of the file to
 * another address) stamps it with the new picture's file name. A new render also passes the view it was drawn with.
 */
export function stampRecipe<R extends MapRecipe>(recipe: R, pictureUrl: string, view?: View): R & { keptAs: string } {
  return { ...storedRecipe(recipe), ...(view && { keptView: view }), keptAs: pictureName(pictureUrl) };
}

/** jsonb text is longer than JSON's by a space after each separator; this stays under the column's 1 MB check. */
const MAX_STORED_BYTES = 1_000_000;

/** Whether the column takes this recipe: a large locked part can carry more than it holds. */
export function fitsStorage(recipe: MapRecipe): boolean {
  const spaced = JSON.stringify(recipe).replace(/[,:]/g, "$& ");
  return new TextEncoder().encode(spaced).length <= MAX_STORED_BYTES;
}

/**
 * A recipe from a backup or a bundle as it may be inserted: read through the parser, its places renamed, or null.
 * A raw value the column refuses would fail the whole batch of places.
 */
export function importableRecipe(raw: unknown, to: (id: string) => string | null): MapRecipe | WindowRecipe | null {
  const window = parseWindow(raw);
  if (window) return { maker: "window", window };
  const parsed = parseMapRecipe(raw);
  if (!parsed) return null;
  const renamed = mapRecipePlaces(parsed, to) as MapRecipe;
  return fitsStorage(renamed) ? renamed : null;
}

/**
 * The stored recipe with its pins' places renamed, for a campaign copy or restore. A place with no counterpart
 * loses the link and keeps the pin. A town and a land are read alike; anything else passes through untouched.
 */
export function mapRecipePlaces(raw: unknown, to: (id: string) => string | null): unknown {
  const key = isObject(raw) ? (raw.maker === "town" ? "town" : raw.maker === "land" ? "land" : null) : null;
  if (!isObject(raw) || key === null) return raw;
  const part = raw[key];
  if (!isObject(part) || !Array.isArray(part.pins)) return raw;
  const pins = part.pins.map((pin: unknown) => {
    if (!isObject(pin) || typeof pin.locationId !== "string") return pin;
    const { locationId, ...rest } = pin;
    const next = to(locationId);
    return next === null ? rest : { ...rest, locationId: next };
  });
  return { ...raw, [key]: { ...part, pins } };
}

/** Which generator draws a place of this type, or null when none does. */
export function generatorFor(type: LocationType): "town" | "land" | null {
  const tier = tierOf(type);
  if (tier === "cosmic" || tier === "land") return "land";
  return tier === "settlement" || tier === "district" ? "town" : null;
}

/** Whether a place is offered a generated map: a type a generator draws, and no battle map, Drawing or Plan to lose. */
export function offersGeneratedMap(
  place: Pick<Location, "location_type" | "is_battle_map" | "map_layer_url" | "source_map_id" | "plan_size">,
): boolean {
  if (generatorFor(place.location_type) === null || place.is_battle_map) return false;
  return place.map_layer_url === null && place.source_map_id === null && place.plan_size === null;
}

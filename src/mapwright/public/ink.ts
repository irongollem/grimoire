/*
 * What a caller chooses about the drawing of a town (#1456, story 4). A hand, a paint and a mood change the drawing
 * and never the map; none reaches the generator.
 */
import type { Zoning } from "@/mapwright/public/land";
import type { Scar } from "@/mapwright/public/types";

/**
 * Every hand the renderer can draw. Surveyor, the ruled plan, is never offered and never stored: a map looks hand
 * drawn and true to nature, never schematic (the maintainer, 19 Dec 2026). It is kept as the render template for the
 * 3D view (#1462), whose pass swaps a town to it; do not delete it as unused or offer it again.
 */
export const HANDS = ["surveyor", "quill", "monk"] as const;
export type Hand = (typeof HANDS)[number];
/** The hands a DM picks from, and the only ones a recipe holds. */
export const PICKED_HANDS = ["quill", "monk"] as const satisfies readonly Hand[];
export type PickedHand = (typeof PICKED_HANDS)[number];
/** Seen from above like the retired default, so a saved Surveyor map keeps its view and only becomes hand drawn. */
export const DEFAULT_HAND: PickedHand = "quill";

export const PAINTS = ["watercolour", "flat", "ink"] as const;
export type Paint = (typeof PAINTS)[number];

/** The mood is a finish like the paint: it changes the drawing and never the map. */
export const LIGHTS = ["day", "dusk", "night"] as const;
export type Light = (typeof LIGHTS)[number];
export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;
export type Season = (typeof SEASONS)[number];
export const WATER_KINDS = ["water", "ice", "lava"] as const;
export type WaterKind = (typeof WATER_KINDS)[number];

export interface Mood {
  light: Light;
  season: Season;
  water: WaterKind;
}

/** What a recipe without a mood draws: the drawing before moods existed. */
export const DEFAULT_MOOD: Mood = { light: "day", season: "summer", water: "water" };

/**
 * The builders' culture: what the lettering, frame, compass, scale bar and buildings look like. A word on screen
 * and a way to draw, never a rule and never a game species. The first set is fantasy peoples.
 */
export const CULTURES = ["human", "dwarven", "elven", "halfling"] as const;
export type Culture = (typeof CULTURES)[number];

/** What a recipe without a culture draws: the drawing before cultures existed. */
export const DEFAULT_CULTURE: Culture = "human";

/**
 * How far the place has fallen. A way to draw the same town, never a change to it: none (today's drawing), waning
 * (lived-in but thinning: some roofs patched or gone, gardens to scrub, fewer lit windows), ruined (many roofless
 * shells, broken wall runs, rubble and overgrowth, bridges broken) and abandoned (mostly shells and foundations,
 * roads fading into grass, trees inside the walls). Landmarks decay last.
 */
export const DECLINES = ["none", "waning", "ruined", "abandoned"] as const;
export type Decline = (typeof DECLINES)[number];

/**
 * WHY the place fell (#1456 story 16: "the population is dying from frost"). A cause is an open choice. Only waning, ruined and abandoned take one; `none` ignores it. Absent means no cause: the
 * plain, even decline.
 */
export const DECLINE_CAUSES = ["frost", "fire", "flood"] as const;
export type DeclineCause = (typeof DECLINE_CAUSES)[number];

/** What a recipe without a decline draws: the drawing before decline existed. */
export const DEFAULT_DECLINE: Decline = "none";

export type MapUnits = "feet" | "metres";

export interface InkPin {
  id: string;
  x: number;
  y: number;
  label: string;
  state: "linked" | "free" | "hot";
}

export interface InkOptions {
  hand: Hand;
  paint: Paint;
  mood: Mood;
  culture: Culture;
  decline: Decline;
  /** Why it fell; ignored while the decline is none. Absent is the plain decline. */
  cause?: DeclineCause;
  /** Quarters the DM painted burned or flooded; drawn whatever the decline is. A land takes none. */
  scars?: readonly Scar[];
  units: MapUnits;
  labels: boolean;
  furniture: boolean;
  pins: InkPin[];
  title: { name?: string; dateLine?: string; sentence?: string };
  /**
   * Names not to letter (#1460): those of the map's child places. The kept picture is what players see, and a place
   * they have not been shown must not be named on it; its pin carries the name instead.
   */
  unlettered?: readonly string[];
}

/** The sheet in sheet units; a device pixel is a unit times the pixel ratio. */
export const SHEET_WIDTH = 1600;
export const SHEET_HEIGHT = 1131;

/**
 * What a caller chooses about the drawing of a land (#1456, story 10): the town's choices that mean something on a
 * land, the realm zoning, and how far the land has fallen (M2b): ink only, so a settlement that falls is drawn as a
 * ruin and the model never changes.
 */
export interface LandInkOptions {
  hand: Hand;
  paint: Paint;
  mood: Mood;
  culture: Culture;
  zoning: Zoning;
  decline: Decline;
  /** Why it fell; ignored while the decline is none. Absent is the plain decline. */
  cause?: DeclineCause;
  units: MapUnits;
  labels: boolean;
  furniture: boolean;
  pins: InkPin[];
  title: { name?: string; dateLine?: string; sentence?: string };
  /**
   * Names not to letter (#1460): those of the map's child places. The kept picture is what players see, and a place
   * they have not been shown must not be named on it; its pin carries the name instead.
   */
  unlettered?: readonly string[];
}

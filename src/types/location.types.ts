import type { Climate, Terrain } from "./calendar.types.ts";
import type { AiProvenance } from "../ai/provenance.ts";
import type { MapLive } from "./mapLive.types.ts";
import type { Enums, Tables, TablesInsert } from "./database.generated.ts";

export type LocationType = Enums<"location_type_enum">;

/** Location types that can hold a store inventory. */
export const STORE_LOCATION_TYPES = new Set<LocationType>([
  "store",
  "tavern",
  "inn",
]);

/**
 * "Vague container" types that represent an area rather than a single mappable
 * point. When the DM picks pins for a location's map we recurse *through* these
 * to find more concrete descendants to offer (e.g. a "Ten Towns" region under
 * an "Icewind Dale" map surfaces the individual towns, not the region itself).
 * Leaf vague containers (no children) are still offered as a fallback.
 */
export const VAGUE_LOCATION_TYPES = new Set<LocationType>([
  "world",
  "plane",
  "continent",
  "region",
  "country",
]);

/**
 * Declaration order is **ladder order**, matching `lib/locations/tiers`. Both
 * type dropdowns — the DM Atlas and the player portal — build their options
 * by iterating this record, so the order here is the order a user reads, and
 * an alphabetical or arbitrary sort would put a broom closet between two
 * continents.
 */
export const LOCATION_TYPE_LABELS: Record<LocationType, string> = {
  world: "World",
  plane: "Plane",

  continent: "Continent",
  region: "Region",
  country: "Country",
  wilderness: "Wilderness",

  city: "City",
  town: "Town",
  village: "Village",

  district: "District",

  building: "Building",
  dungeon: "Dungeon",
  store: "Store",
  tavern: "Tavern",
  inn: "Inn",
  wilds: "Wilds",

  room: "Room",
  grounds: "Grounds",

  other: "Other",
};

/**
 * Type colours are a **tier ramp, not a palette of kinds** — do not reshuffle
 * these into "a red for dungeons, a green for forests". That was the previous
 * scheme, and it meant colour carried no information the type label did not
 * already carry, while the one thing a DM cannot read from a label — what
 * kind of map this place gets, and how its children sit on it — went
 * unencoded entirely.
 *
 * The ramp runs cool-to-warm along the ladder in `lib/locations/tiers`, which
 * reads as distance: the far and cosmic are cold, the near and enclosed are
 * warm.
 *
 *   cosmic      violet   — the void
 *   land        blue     — no floor plan, seen from above (continent, region,
 *                          country, wilderness — pins all the way down)
 *   settlement  teal     — where people gather
 *   district    lime     — geography one step in: still pins, not a floor plan
 *   site        amber    — a floor plan; hearth-light, walls you can trace
 *   interior    rust     — fully enclosed
 *   other       grey     — no tier claimed
 *
 * Within a tier, lightness steps by **enclosure**, darkest = most enclosed.
 * `land` runs continent → region → country → wilderness, lightest last:
 * `wilderness` is the least enclosed thing on the ladder. `site` now steps
 * six types — dungeon (underground, windowless) darkest, then building, then
 * store/tavern/inn, then `wilds` lightest of all: it is a site with a floor
 * plan (regions, doors, placements) but no roof, so it takes the site ramp's
 * lightest rung rather than a hue of its own. `dungeon` and `wilderness` no
 * longer share a hue family; under the old ladder they did, which was the bug
 * (#810) — they are not the same kind of map, whatever their footprint on the
 * page.
 *
 * `interior` also now steps two types instead of one (#886): `room` darkest
 * — walled and roofed, fully enclosed — then `grounds` lighter — an outdoor
 * area *inside* a site (a glade, a grave plot, a hedge maze), open air like
 * `wilds` but bound to a floor plan the way a room is, not a site of its own.
 * `grounds` and `wilds` sit one hue-step apart across the site/interior seam
 * rather than sharing a family, the same reasoning as `dungeon`/`wilderness`:
 * a wood the party walks through *is* a site (it has its own floor plan);
 * a clearing traced inside another site's floor plan is one of its rooms.
 *
 * Values stay 6-digit hex: several call sites append an alpha pair
 * (`LOCATION_TYPE_COLORS[t] + "22"`) to derive a tint.
 */
export const LOCATION_TYPE_COLORS: Record<LocationType, string> = {
  world: "#6d28d9",
  plane: "#8b5cf6",

  continent: "#1d4ed8",
  region: "#3b82f6",
  country: "#60a5fa",
  wilderness: "#93c5fd",

  city: "#0f766e",
  town: "#14b8a6",
  village: "#2dd4bf",

  district: "#4d7c0f",

  building: "#92400e",
  dungeon: "#78350f",
  store: "#b45309",
  tavern: "#d97706",
  inn: "#f59e0b",
  wilds: "#fbbf24",

  room: "#9a3412",
  grounds: "#c2410c",

  other: "#6b7280",
};

/** A pin placed on a location's map, pointing to one of its direct children. */
export type MapPin = {
  child_location_id: string;
  /** Denormalised so players can read without a separate location query. */
  child_name: string;
  child_type: LocationType;
  /** Sigil/emblem image URL — shown inside the hover token. */
  child_image_url: string | null;
  /** Fraction of map width (0–1). */
  x: number;
  /** Fraction of map height (0–1). */
  y: number;
  visible_to_players: boolean;
};

/** What the Picture's local moving file is (#1125 decision 6). `kind` picks the element that plays it. */
export type MapMotion = {
  kind: "video" | "animated";
  file_name: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
};

/**
 * A generated map's recipe as the row holds it (#1456), DM-only; read it with `parsePlaceRecipe`. Not the generated
 * `Json`: unwrapping one more recursive column through `ref<Location>` is too deep for the checker.
 */
export type StoredMapRecipe = Record<string, unknown>;

/**
 * A place, as the `locations` table holds it (`Tables<"locations">`) with the
 * jsonb columns read as their documented shapes and the two free-text
 * terrain columns as their unions. Notes on columns that need one:
 *
 * - `climate` / `terrain`: null inherits the parent place's, then the
 *   campaign's (#1086).
 * - `audience`: who the place is shown to: nobody, the party or the named
 *   characters (#1292 6b). Players read it with `audience_members` empty.
 * - `book_nook_id`: the Book Nook this place shows (#1142); at most one place
 *   per nook.
 * - `setting_source`: shipped source that seeded this row via Populate
 *   Setting, a setting key or `'planar'`; null when the user made it. Content
 *   we ship does not count against free-tier quotas (`check_quota`,
 *   `lib/populateSetting/settingContent`).
 * - `is_battle_map`: marks the map as a tactical battle map. It is hidden
 *   from the player atlas (so fog of war is not trivially bypassed) and the
 *   VTT layer enables grid calibration, token drag and fog.
 * - `grid_calibration`: VTT grid calibration for `map_url`.
 * - `map_layer_url`: the Drawing layer, a transparent bake of the
 *   Cartographer drawing in `source_map_id`, re-baked on every save of the
 *   drawing (#884). Read through `lib/locations/mapStack.ts`, never directly.
 * - `map_layer_stand_url`: the Drawing's standing half (props, walls, doors,
 *   labels); the battle map lays its grid between `map_layer_url` (the
 *   ground) and this. Null for a drawing published before the split.
 * - `map_layer_stand_live_url`: the standing half without the props that sway
 *   in the live layer (#1073), shown only while the top live layer animates.
 * - `map_layer_calibration`: `GridCalibration` of `map_layer_url`, computed by
 *   Publish from the bake's own padding. Null iff `map_layer_url` is null.
 * - `map_live`: the live-layer snapshot Publish writes beside the Drawing
 *   (epic #1073). Players cannot read `dungeon_maps`, so it rides on the
 *   location. Only meaningful for `map_layer_url`.
 * - `map_scale`: how far apart two points on the Picture are (#932). Read
 *   through `lib/locations/mapScale.ts`: the jsonb is untrusted there.
 * - `map_motion`: the Picture moves (#1125 decision 6); the file lives only in
 *   the DM's browser while `map_url` holds a WebP still. Never readable by
 *   players.
 * - `plan_size`: `{cols, rows}` for a site whose Plan is traced on a blank
 *   grid with no Picture and no Drawing beneath it.
 * - `era_start` / `era_end`: optional in-world year bounds; the place is only
 *   "current" while the campaign's `current_year` falls within them.
 * - `audio_theme`: theme label requested from the soundboard (#790); null
 *   inherits from the nearest ancestor with a theme (#868), and the reserved
 *   `SILENCE_THEME` (`lib/audio/audioThemes.ts`) is authorable silence.
 * - `sort_order`: manual order among siblings, written only by the
 *   `reorder_locations` RPC; null sorts last. See `compareSiblings` in
 *   `lib/locations/tree`.
 * - `map_published_rev`: the `dungeon_maps.rev` the last Publish to Atlas
 *   carried (#868); null means never published from the Cartographer.
 * - `is_level`: this place is a floor of its parent site, assigned by the DM
 *   (migration `20260928195128`, guarded by `guard_location_room_parent`).
 *
 * What the columns mean beyond their type:
 * - `terrain`: Null inherits the parent place's terrain, then means none in particular.
 * - `grid_calibration`: VTT battle map grid calibration for `map_url`. When set, the VTT layer can overlay a 5-ft
 *   grid and snap tokens. `cells_per_image_width` is the count of 5-ft squares spanning the
 *   image's natural width; `origin_x_pct` / `origin_y_pct` (0–1) place cell (0,0) on the image.
 * - `map_scale`: How far apart two points on the Picture are, for a world, region or city map measured in miles or
 *   kilometres (#932). Null until the DM sets it. Read through `lib/locations/mapScale.ts`: the jsonb is
 *   untrusted there.
 * - `map_motion`: The Picture moves (#1125 decision 6): a GIF, animated WebP/APNG, WebM or MP4 that lives only in the
 *   DM's browser (OPFS, keyed by this place's id) while `map_url` holds a WebP still. Null: the Picture
 *   is a still. Never readable by players.
 * - `audio_theme`: Theme label requested from the soundboard when the DM presses Play ambience on this place in the
 *   Atlas (`useAmbiencePlayback`), or when the party actually arrives here during a session
 *   (`usePartyAmbience`, #790); resolves against ambient playlists tagged with it. Null = INHERIT
 *   (#868): walk up `parent_id` to the nearest ancestor with a theme, so a dungeon themed once themes
 *   every room. The reserved label `SILENCE_THEME` (`lib/audio/audioThemes.ts`) is authorable silence
 *   — it resolves to nothing and stops the walk. A top-level location with null is still "leave audio
 *   alone".
 * - `sort_order`: Manual order among siblings; `null` sorts last ("no order claimed yet"). Written only by the
 *   `reorder_locations` RPC — ordinary saves never touch it, so rearranging siblings doesn't bump
 *   `updated_at` or invalidate the embedding source hash. See `lib/locations/tree`'s `compareSiblings`
 *   for the full sort key (tier, then this, then name).
 */
export type Location = Omit<
  Tables<"locations">,
  | "climate"
  | "terrain"
  | "map_pins"
  | "grid_calibration"
  | "map_layer_calibration"
  | "map_live"
  | "map_scale"
  | "map_motion"
  | "map_recipe"
  | "plan_size"
  | "ai_provenance"
  | "setting_source"
  | "demo_source"
  | "name_culture_id"
> & {
  /** The name culture this place pins (#1449): a campaign roll table's uuid or a library table's id; null inherits the parent's. */
  name_culture_id?: string | null;
  climate: Climate | null;
  terrain: Terrain | null;
  map_pins: MapPin[];
  grid_calibration: GridCalibration | null;
  map_layer_calibration: GridCalibration | null;
  map_live: MapLive | null;
  map_scale: MapScale | null;
  map_motion: MapMotion | null;
  map_recipe: StoredMapRecipe | null;
  plan_size: { cols: number; rows: number } | null;
  setting_source?: string | null;
  ai_provenance?: AiProvenance | null;
};

/**
 * The columns the campaign-wide place list loads (#972, story 15): the tree,
 * the map stack and the cheap display fields, never `description`, `notes`,
 * `map_pins` or the sharing flags. `LOCATION_SUMMARY_COLUMNS` is the single
 * source for both the select string and the type, so they cannot drift. A
 * place shown in full is read by id (`useLocation`).
 */
export const LOCATION_SUMMARY_COLUMNS = [
  "id",
  "user_id",
  "campaign_id",
  "parent_id",
  "name",
  "location_type",
  "climate",
  "terrain",
  "sort_order",
  "is_level",
  "image_url",
  "audio_theme",
  "is_battle_map",
  "era_start",
  "era_end",
  "map_url",
  "grid_calibration",
  "map_layer_url",
  "book_nook_id",
  "map_layer_stand_url",
  "map_layer_calibration",
  "map_motion",
  "plan_size",
  "map_published_rev",
  "player_summary",
  "tags",
  "source_map_id",
  "name_culture_id",
] as const satisfies ReadonlyArray<keyof Location>;

export type LocationSummaryColumn = (typeof LOCATION_SUMMARY_COLUMNS)[number];

export type LocationSummary = Pick<Location, LocationSummaryColumn>;

export const LOCATION_SUMMARY_SELECT = LOCATION_SUMMARY_COLUMNS.join(", ");

export type GridCalibration = {
  cells_per_image_width: number;
  origin_x_pct: number;
  origin_y_pct: number;
  /**
   * Display opacity for grid line overlays on this map, 0..1. Useful for
   * maps that already ship with painted gridlines (Cartographer bakes,
   * pre-printed tile maps) — the DM can dim or hide the overlay so the
   * underlying grid does the visual work. Defaults to 0.35 when omitted.
   */
  grid_opacity?: number;
  /**
   * The map-cell coordinate — in the authoring tool's own cell space, e.g.
   * a Cartographer `DungeonMap`'s `CellKey` (`src/types/dungeonMap.types.ts`)
   * — that corresponds to image cell (0,0): the cell whose top-left corner
   * sits at (`origin_x_pct`, `origin_y_pct`).
   *
   * Exists because a baked map image is not a 1:1 crop of the authored map:
   * `src/cartographer/lib/bake.ts` pads the painted bounding box by
   * `DEFAULT_BAKE_PADDING_CELLS` (3) cells on every side, so image cell (0,0)
   * is that *padded* corner, not the map's own (0,0) — it is map cell
   * `(minX - padding, minY - padding)`. Without this offset, anything that
   * resolves a traced/painted region back to its authored map cell
   * (encounters, traps, features keyed by `CellKey`) would silently drift by
   * the padding amount.
   *
   * Optional, defaulting to (0, 0) so every calibration written before this
   * field existed — including the ones `useMapExport.ts` already wrote with
   * an implicit (0,0) — keeps resolving exactly as it did before.
   */
  origin_cell_x?: number;
  origin_cell_y?: number;
  /**
   * The picture's natural height divided by its natural width (#1202). A property of the picture, so it survives a
   * change of `cells_per_image_width`. It exists so the server, which never loads the picture, knows where the map
   * ends: rows run 0 to `ceil(cells_per_image_width * image_height_over_width) - 1`. Written where a calibration is
   * made from a picture whose size is known, and healed by the DM's browser when it opens the map (`useHealPictureShape`).
   * Optional: a calibration written before this field, on a map nobody has opened since, has none.
   */
  image_height_over_width?: number;
};

/**
 * Two points on the map and the distance the DM says lies between them. The
 * points are fractions (0..1) of the image's natural width and height, the
 * same frame as `MapPin`, so the scale survives the picture being shown at any
 * size and stays editable. Mirrors `locations_map_scale_shape_check`.
 */
export type MapScale = {
  unit: "mi" | "km";
  /** Greater than zero, in `unit`. */
  distance: number;
  a: { x: number; y: number };
  b: { x: number; y: number };
};

export const DEFAULT_GRID_OPACITY = 0.35;

/**
 * What an insert may carry: every column the table takes except the ones the
 * server owns, with the jsonb columns typed as their shapes. Omitted columns
 * take their defaults (null for climate and terrain, so the place inherits
 * its parent's; null for a map layer, scale or motion; false for `is_level`).
 *
 * What the columns mean beyond their type:
 * - `map_published_rev`: Written by Publish to Atlas only.
 */
export type LocationInsert = Omit<
  TablesInsert<"locations">,
  | "id"
  | "user_id"
  | "created_at"
  | "updated_at"
  | "demo_source"
  | "climate"
  | "terrain"
  | "map_pins"
  | "grid_calibration"
  | "map_layer_calibration"
  | "map_live"
  | "map_scale"
  | "map_motion"
  | "plan_size"
  | "ai_provenance"
> & {
  climate?: Climate | null;
  terrain?: Terrain | null;
  map_pins?: MapPin[];
  grid_calibration?: GridCalibration | null;
  map_layer_calibration?: GridCalibration | null;
  map_live?: MapLive | null;
  map_scale?: MapScale | null;
  map_motion?: MapMotion | null;
  plan_size?: { cols: number; rows: number } | null;
  ai_provenance?: AiProvenance | null;
};
export type LocationUpdate = Partial<LocationInsert>;

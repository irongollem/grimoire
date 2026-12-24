// Tile pack schema — source of truth for what every pack must contain.
// See context/features/cartographer.md "Tile Pack System".

import type { MotionOverlay } from "../../../types/mapLive.types.ts";

export interface RandomCategoryDef {
  kind: "random";
  min: number;
  max: number;
}

export interface DirectionalCategoryDef {
  kind: "directional";
  sides: readonly string[];
  variantsPerSide?: number;
  optional?: boolean;
}

export interface OptionalCategoryDef {
  kind: "optional";
  min: 0;
  max: number;
}

export type CategoryDef = RandomCategoryDef | DirectionalCategoryDef | OptionalCategoryDef;

/**
 * The manifest versions an uploaded pack may declare. 5 only added optional categories (the bounds, #1465), so a
 * complete 4 pack is still whole. Read by the browser's check and by the server's.
 */
export const UPLOAD_SCHEMA_VERSIONS: readonly number[] = [4, 5];

export const TILE_PACK_SCHEMA = {
  version: 5,
  categories: {
    // Schema v4: 64 so a continuous floor can be cut 8x8 (manifest `continuous`).
    floor:          { kind: "random",      min: 8,  max: 64 },
    wallSegmentH:   { kind: "random",      min: 2,  max: 6  },
    wallSegmentV:   { kind: "random",      min: 2,  max: 6  },
    wallJoint:      { kind: "directional", sides: ["L_NE","L_SE","L_SW","L_NW","T_N","T_E","T_S","T_W","CROSS"], optional: true },
    // Rounded corners were dropped in #1063; the vector brush draws rounded rooms.
    // Schema v4 (#1065) replaced the four door categories: a door is a doorway
    // (the opening and its frame, in the wall band) plus a separate leaf the
    // renderer turns on its hinge. doorwayV is rotation-derived from doorwayH.
    doorwayH:       { kind: "random",      min: 1,  max: 3  },
    doorwayV:       { kind: "random",      min: 1,  max: 3  },
    doorLeaf:       { kind: "random",      min: 1,  max: 3  },
    solidBlock:     { kind: "random",      min: 4,  max: 12 },
    stairsUp:       { kind: "directional", sides: ["N","E","S","W"], optional: true },
    stairsDown:     { kind: "directional", sides: ["N","E","S","W"], optional: true },
    // Schema v4 (#1065): terrain, curbs, wall fittings. All optional.
    curbH:          { kind: "optional",    min: 0,  max: 6  },
    curbV:          { kind: "optional",    min: 0,  max: 6  },
    curbPost:       { kind: "optional",    min: 0,  max: 2  },
    terrainWater:   { kind: "optional",    min: 0,  max: 64 },
    edgeGrateH:     { kind: "optional",    min: 0,  max: 3  },
    edgeGrateV:     { kind: "optional",    min: 0,  max: 3  },
    edgeSluiceH:    { kind: "optional",    min: 0,  max: 3  },
    edgeSluiceV:    { kind: "optional",    min: 0,  max: 3  },
    wallDecal:      { kind: "optional",    min: 0,  max: 8  },
    // Schema v5 (#1465): outdoor bounds. One strip per variant, painted horizontal and turned by the renderer to any
    // direction, so there are no V categories. Rows each one may paint: `BOUND_BANDS`.
    boundFence:     { kind: "optional",    min: 0,  max: 4  },
    boundHedge:     { kind: "optional",    min: 0,  max: 4  },
    boundCliff:     { kind: "optional",    min: 0,  max: 4  },
    boundPier:      { kind: "optional",    min: 0,  max: 4  },
    rubble:         { kind: "optional",    min: 0,  max: 4  },
    debris:         { kind: "optional",    min: 0,  max: 4  },
    objectChest:    { kind: "optional",    min: 0,  max: 4  },
    objectBarrel:   { kind: "optional",    min: 0,  max: 4  },
    objectTable:    { kind: "optional",    min: 0,  max: 4  },
    objectStatue:   { kind: "optional",    min: 0,  max: 4  },
    objectPillar:   { kind: "optional",    min: 0,  max: 4  },
    objectBrazier:  { kind: "optional",    min: 0,  max: 4  },
    // Schema v3 (#804): trap hazard glyphs — drawing hints for
    // `traps.hazard_glyph`. All optional, so a v2 pack stays valid; most
    // packs will render these via the procedural placeholder (see
    // hazardPlaceholders.ts) for a long time before real art exists.
    hazardPit:             { kind: "optional", min: 0, max: 4 },
    hazardPressurePlate:   { kind: "optional", min: 0, max: 4 },
    hazardTripwire:        { kind: "optional", min: 0, max: 4 },
    hazardFallingBlock:    { kind: "optional", min: 0, max: 4 },
    hazardDartWall:        { kind: "optional", min: 0, max: 4 },
    hazardBlade:           { kind: "optional", min: 0, max: 4 },
    hazardFlameJet:        { kind: "optional", min: 0, max: 4 },
    hazardGlyph:           { kind: "optional", min: 0, max: 4 },
    hazardNet:             { kind: "optional", min: 0, max: 4 },
    hazardAlarm:           { kind: "optional", min: 0, max: 4 },
    hazardCollapsingFloor: { kind: "optional", min: 0, max: 4 },
    // Drawn for a placed trap whose hazard_glyph is null — still a marker,
    // never an empty cell (see cartographer/lib/glyphs.ts).
    hazardGeneric:         { kind: "optional", min: 0, max: 4 },
    // Schema v3 (#804): dungeon feature glyphs — drawing hints for
    // `dungeon_features.feature_glyph`. Same contract as the hazard set above.
    featureSecretDoor:     { kind: "optional", min: 0, max: 4 },
    featureHiddenPassage:  { kind: "optional", min: 0, max: 4 },
    featureCache:          { kind: "optional", min: 0, max: 4 },
    featureMovingWall:     { kind: "optional", min: 0, max: 4 },
    featureLever:          { kind: "optional", min: 0, max: 4 },
    featureAltar:          { kind: "optional", min: 0, max: 4 },
    featureFountain:       { kind: "optional", min: 0, max: 4 },
    featureStatue:         { kind: "optional", min: 0, max: 4 },
    featureRubble:         { kind: "optional", min: 0, max: 4 },
    featureInscription:    { kind: "optional", min: 0, max: 4 },
    // Drawn for a placed feature whose feature_glyph is null — same rule as
    // hazardGeneric above.
    featureGeneric:        { kind: "optional", min: 0, max: 4 },
  },
} as const satisfies { version: number; categories: Record<string, CategoryDef> };

export const OBJECT_CATEGORIES = [
  "objectChest",
  "objectBarrel",
  "objectTable",
  "objectStatue",
  "objectPillar",
  "objectBrazier",
] as const satisfies readonly PackCategory[];

export type ObjectCategory = (typeof OBJECT_CATEGORIES)[number];

export type PackCategory = keyof typeof TILE_PACK_SCHEMA.categories;

const REQUIRED_CATEGORIES_INTERNAL = (Object.entries(TILE_PACK_SCHEMA.categories) as [PackCategory, CategoryDef][])
  .filter(([, def]) => {
    if (def.kind === "optional") return false;
    if (def.kind === "directional" && def.optional) return false;
    return true;
  })
  .map(([k]) => k);

export const REQUIRED_CATEGORIES: readonly PackCategory[] = REQUIRED_CATEGORIES_INTERNAL;

export const BASE_TILE_SIZE = 128;

/**
 * How far each bound strip (#1465) reaches either side of its line, in cells. The line is the tile's centre row; a
 * cliff's face and a pier's posts hang below it. One table for the painter, the placeholder and the authoring templates.
 */
export const BOUND_BANDS = {
  boundFence: { above: 0.125, below: 0.125 },
  boundHedge: { above: 0.25, below: 0.25 },
  boundCliff: { above: 0.125, below: 0.375 },
  boundPier: { above: 0.0625, below: 0.25 },
} as const satisfies Partial<Record<PackCategory, { above: number; below: number }>>;

export type BoundCategory = keyof typeof BOUND_BANDS;

export function isBoundCategory(category: PackCategory): category is BoundCategory {
  return Object.hasOwn(BOUND_BANDS, category);
}

/**
 * Whether a category lies on the floor rather than standing up from it.
 *
 * Flat things (heaps, nests, rubble, trap and feature glyphs) get ambient
 * occlusion only: an offset cast shadow makes a flat thing look lifted off the
 * floor (#1065 decision 3). Everything that stands (objects, walls, curbs) casts.
 */
export function isFlatCategory(category: PackCategory): boolean {
  return (
    category === "rubble" ||
    category === "debris" ||
    category.startsWith("hazard") ||
    category.startsWith("feature")
  );
}

/**
 * Where a door leaf hinges and how far it swings when no pack says otherwise.
 * The leaf tile is the closed leaf exactly where it sits in a `doorwayH`
 * opening: the opening spans x 0.25..0.75 of the tile on the band's centre
 * line, so the hinge is at the leaf's left end.
 */
export const DEFAULT_DOOR_LEAF = { hingeX: 0.25, hingeY: 0.5, openDegrees: 80 } as const;

export interface AssetSlot {
  side?: string;
  variant: number;
  url: string;
  byteSize?: number;
  /**
   * When these bytes were last written, as a millisecond epoch.
   *
   * A replaced tile lands at the *same* path as the one it replaces — the path
   * is derived from the slot's identity, not its contents — and the CDN Worker
   * hands every object back as `public, max-age=2592000, immutable`. So a tile
   * regenerated or re-uploaded on a pack a DM has already loaded would keep
   * rendering as the old art for a month, in their browser and at the edge.
   * Readers append this as a query parameter, which changes the cache key
   * without moving the object. `byteSize` cannot stand in for it: two
   * different 128x128 WebPs can encode to the same length.
   *
   * Optional because every tile written before 22 Sep 2026 predates it — an
   * absent `rev` simply falls back to the pack version, which is what those
   * URLs already carried.
   */
  rev?: number;
}

/**
 * A thing that gives light (a torch, a lantern, a glowing mushroom), in the terms of the 5e rules (the same in 2014
 * and 2024): bright light in a radius of `bright` feet and dim light for an additional `dim` feet, so a torch is
 * `{ bright: 20, dim: 20 }`, a candle 5 and 5, a hooded lantern 30 and 30. Something the rules list no light for is
 * given the nearest listed source (a brazier or a campfire as a torch); a glow that only shows its surroundings is dim
 * light only (`bright: 0`). The map lays a glow in `color` that holds across the bright radius and fades to nothing
 * through the dim ring; the glows of neighbours mix. `intensity` is the glow's alpha in the bright light,
 * `0 < i <= 1`; absent, `DEFAULT_LIGHT_INTENSITY`. Feet turn into cells at `FEET_PER_CELL`.
 */
export type TileLight = {
  /** `#rrggbb`. */
  color: string;
  /** Radius of bright light in feet, 0..`MAX_LIGHT_FEET`. */
  bright: number;
  /** Further feet of dim light beyond the bright radius, 0..`MAX_LIGHT_FEET`; bright and dim are not both 0. */
  dim: number;
  intensity?: number;
  /**
   * Epic #1073, at most one of `flicker` and `pulse`, a fraction `0 < x <= 1` by which the live battle map brightens
   * the glow above its steady baked level. `flicker` is a fire (fast and irregular), `pulse` a glow that breathes
   * (slow and smooth). The baked picture always holds the steady glow; only the live layer moves.
   */
  flicker?: number;
  pulse?: number;
};

/**
 * Epic #1073: how a standing thing sways in the live battle map (a forest's trees, mushrooms, reeds). `amount` is
 * the furthest it leans from upright in degrees, `0 < a <= 8`; `speed` is the rate of the sway in rad/s, `0 < s <= 4`.
 */
export type SwayMotion = {
  amount: number;
  speed: number;
};

export const DEFAULT_LIGHT_INTENSITY = 0.35;

/** One map cell is a 5-foot square, as the rules draw it. */
export const FEET_PER_CELL = 5;

/** The most either radius of a light may be, in feet (a bullseye lantern's 60). */
export const MAX_LIGHT_FEET = 60;

/** The widest a light reaches, in cells: the drawing gathers sources this far outside its window. */
export const MAX_LIGHT_RANGE = (MAX_LIGHT_FEET * 2) / FEET_PER_CELL;

export interface TilePackManifest {
  pack_id: string;
  name: string;
  description: string;
  pack_version: number;
  schema_version: number;
  base_tile_size: typeof BASE_TILE_SIZE;
  assets: Partial<Record<PackCategory, AssetSlot[]>>;
  /** Per-category RGB base colour for procedural placeholder tiles. When absent,
   *  placeholderTile falls back to the built-in stone-dungeon defaults. Image
   *  generators may also read this palette for colour-aware prompt construction. */
  palette?: Partial<Record<PackCategory, [number, number, number]>>;
  /**
   * Schema v4: the texture period, in cells, of a category drawn as one
   * continuous surface. Its variants are the cells of a single seamless
   * texture in row-major order and the renderer picks by position instead of
   * by hash. A category without a period keeps the stored hash variant.
   */
  continuous?: Partial<Record<PackCategory, number>>;
  /**
   * Schema v4: a display name per variant, so a forest's `objectPillar` reads
   * "Old tree" in the stamp picker and a sewer's decals read "Rat hole".
   */
  labels?: Partial<Record<PackCategory, string[]>>;
  /**
   * Schema v4: how the door leaf moves. `hingeX`/`hingeY` are the hinge's
   * position in the leaf tile as fractions 0..1 of the tile; `openDegrees` is
   * how far an open door swings. Absent: `DEFAULT_DOOR_LEAF`.
   */
  doorLeaf?: { hingeX: number; hingeY: number; openDegrees: number };
  /**
   * Schema v4: the light each variant gives, indexed by variant like `labels`. A `null` entry (or a category with no
   * entry) gives none. A lit lantern or a glowing mushroom lights the floor around it in its own colour.
   */
  lights?: Partial<Record<PackCategory, (TileLight | null)[]>>;
  /**
   * Categories this pack draws lying flush with the ground, so they cast no shadow and no contact rim: surf along a
   * beach, where the curb is a line of foam and not a stone lip (Water, 16 Oct 2026). Flush curbs also mean the
   * water is level with its banks, so it gets no darkened sunk edge. Absent: every piece casts as its category does.
   */
  flush?: PackCategory[];
  /**
   * Epic #1073: animated overlays the live battle map lays over this set's water. `terrainWater` drifts over the
   * painted water cells, `solidBlock` over the set's outer mass (the Water set's open sea). Urls are relative to the
   * pack folder (`motion/foam.webp`) and resolved to absolute where slot urls are.
   */
  motion?: Partial<Record<"terrainWater" | "solidBlock", MotionOverlay[]>>;
  /**
   * Epic #1073: which variants sway in the live battle map, indexed by variant like `lights`. A `null` entry (or a
   * category with no entry) stands still. Only standing objects sway, so a forest's trees and not its rubble.
   */
  sway?: Partial<Record<PackCategory, (SwayMotion | null)[]>>;
}

export function categoryDef(cat: PackCategory): CategoryDef {
  return TILE_PACK_SCHEMA.categories[cat] as CategoryDef;
}

/**
 * `wallSegmentH` → `wall segment H`, `hazardPressurePlate` → `hazard pressure plate`.
 *
 * The schema's category keys are camelCase identifiers, and two callers were
 * each putting one in front of a human — or a model — verbatim:
 *
 *  - the admin slot grid rendered `WALLSEGMENTH` and `HAZARDCOLLAPSINGFLOOR`
 *    as group headings (`text-eyebrow` uppercases whatever it is handed), in
 *    a list whose entire purpose is scanning for the right slot;
 *  - `categoryRequest`'s fallback branch — which serves every one of the ~30
 *    optional categories — interpolated the key straight into the prompt, so
 *    gpt-image-2 was being asked for "a top-down hazardPressurePlate overlay".
 *
 * Single-character words are left capitalised, because the trailing `H`/`V`
 * on the directional categories is an axis, not the start of a word.
 */
export function categoryLabel(category: PackCategory | string): string {
  return category
    .replace(/([A-Z])/g, " $1")
    .trim()
    .split(/\s+/)
    .map((word) => (word.length === 1 ? word : word.toLowerCase()))
    .join(" ");
}

/**
 * How thick a wall band is, as a fraction of the tile — the width of the strip
 * a `wallSegment`, `door*` or joint paints across the gridline.
 *
 * **25%, which is exactly 32px at the 128px base tile.** The number is chosen
 * to stay an integer at every zoom the renderer uses (32 → 16 → 8); 20% would
 * be 25.6px and fractional at almost every tile size.
 *
 * It lives here because four places independently decided this and all four
 * disagreed, which is visible on a map as a wall that changes width where it
 * meets a corner. Measured 21 Sep 2026:
 *
 * | source | band |
 * |---|---|
 * | `normalizeGeneratedTile` (every generated tile) | 23px (0.18) |
 * | `placeholderTile` (every procedural fallback) | 23px (0.18) |
 * | `renderMap` / `bake` corner joints | 35px (35/128) |
 * | `wood-interior`'s extracted art | 37px |
 * | `celestial-observatory` horizontal walls | 22px |
 * | `celestial-observatory` **vertical** walls | **14px** |
 *
 * The last two are the same pack — hand-authored through the CLI, tile by
 * tile, with its vertical walls at half the thickness of its horizontal ones.
 * No amount of care catches this by eye; it needs one constant.
 */
export const WALL_BAND_RATIO = 0.25;

/** `WALL_BAND_RATIO` in pixels of a base tile — 32. */
export const WALL_BAND_PX = Math.round(BASE_TILE_SIZE * WALL_BAND_RATIO);

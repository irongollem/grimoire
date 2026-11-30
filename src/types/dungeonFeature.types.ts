import type { AiProvenance } from "@/ai/provenance";
import type { ObjectMaterial, ObjectSize } from "@/rules/objects";
import type { Tables, TablesInsert } from "./database.generated.ts";

export const DUNGEON_FEATURE_TYPES = [
  "Secret Door",
  "Hidden Passage",
  "Treasure Chest",
  "Hidden Cache",
  "Concealed Alcove",
  "Moving Wall",
  "Door",
  "Lock",
  "Object",
  "Other",
] as const;
export type DungeonFeatureType = (typeof DUNGEON_FEATURE_TYPES)[number];

export const DUNGEON_FEATURE_TYPE_BG: Record<DungeonFeatureType, string> = {
  "Secret Door":       "bg-feature-secret-door",
  "Hidden Passage":    "bg-feature-hidden-passage",
  "Treasure Chest":    "bg-feature-treasure-chest",
  "Hidden Cache":      "bg-feature-hidden-cache",
  "Concealed Alcove":  "bg-feature-concealed-alcove",
  "Moving Wall":       "bg-feature-moving-wall",
  Door:                "bg-feature-door",
  Lock:                "bg-feature-lock",
  Object:              "bg-feature-object",
  Other:               "bg-feature-other",
};

export const DUNGEON_FEATURE_TRIGGERS = [
  "Lever",
  "Pressure Plate",
  "Bookshelf",
  "Candlestick",
  "Keyword",
  "Puzzle",
  "Key",
  "Button / Knob",
  "Magic Sensor",
  "Combination",
  "None",
  "Other",
] as const;
export type DungeonFeatureTrigger = (typeof DUNGEON_FEATURE_TRIGGERS)[number];

/** How this feature draws on a site map (#804). Same contract as
 *  `traps.hazard_glyph` — matches the CHECK constraint on
 *  `dungeon_features.feature_glyph` (migration 20260906200347): an app-level
 *  visual kind, never a pack asset id. */
export const FEATURE_GLYPHS = [
  "secret_door",
  "hidden_passage",
  "cache",
  "moving_wall",
  "lever",
  "altar",
  "fountain",
  "statue",
  "rubble",
  "inscription",
] as const;
export type FeatureGlyph = (typeof FEATURE_GLYPHS)[number];

export const FEATURE_GLYPH_LABELS: Record<FeatureGlyph, string> = {
  secret_door:    "Secret Door",
  hidden_passage: "Hidden Passage",
  cache:          "Cache",
  moving_wall:    "Moving Wall",
  lever:          "Lever",
  altar:          "Altar",
  fountain:       "Fountain",
  statue:         "Statue",
  rubble:         "Rubble",
  inscription:    "Inscription",
};

/** The text columns that a check constraint holds to a union, and the jsonb one: the same for the DM's table and the library's. */
type DungeonFeatureShapes = {
  feature_type: DungeonFeatureType;
  trigger_type: DungeonFeatureTrigger | null;
  feature_glyph: FeatureGlyph | null;
  object_material: ObjectMaterial | null;
  object_size: ObjectSize | null;
  image_focal_point: { x: number; y: number } | null;
};
type DungeonFeatureShapeKey = keyof DungeonFeatureShapes;

/**
 * A DM's dungeon feature, as `dungeon_features` holds it. Column notes:
 *
 * - `campaign_id`: null is available in every campaign; set is only visible
 *   when that campaign is active (#800).
 * - `perception_dc` / `investigation_dc` / `arcana_dc`: the DC to notice the
 *   feature, to understand its mechanism or find hidden compartments, and for
 *   a magically concealed one.
 * - `feature_glyph`: how this feature draws on a site map (#804). Null: the
 *   renderer falls back to a generic feature marker, never an empty cell.
 * - `object_*`, `damage_threshold`, `break_dc`, `lock_dc`: the DMG object
 *   block (migration 20261030214202), set when the feature is a physical thing
 *   the party can attack, force or pick. Material and size are what the
 *   book's AC and hit points follow (`src/rules/objects.ts`); AC and HP are
 *   stored so a DM can set a sturdier door's numbers by hand. All null for a
 *   feature that is not a breakable object.
 * - `contents_description`: what is inside, or what happens when opened.
 * - `ai_provenance` (#910): flipped to edited by the editor on a content change.
 *
 * What the columns mean beyond their type:
 * - `campaign_id`: NULL = available in every campaign; set = only visible when that campaign is active. The DM picks,
 *   per feature (#800) — existing rows stay null.
 * - `perception_dc`: Passive Perception / active Perception DC to notice the feature.
 * - `investigation_dc`: Investigation DC to understand the mechanism or find hidden compartments.
 * - `arcana_dc`: Arcana DC — for magically concealed features.
 * - `break_dc`: Strength check DC to force it open or break it.
 * - `lock_dc`: DC to pick its lock with thieves' tools.
 * - `contents_description`: What's inside / what happens when opened.
 */
export type DungeonFeature = Omit<
  Tables<"dungeon_features">,
  DungeonFeatureShapeKey | "ai_provenance"
> &
  DungeonFeatureShapes & {
    ai_provenance?: AiProvenance | null;
  };

export type DungeonFeatureInsert = Omit<
  TablesInsert<"dungeon_features">,
  "id" | "user_id" | "created_at" | "updated_at" | DungeonFeatureShapeKey | "ai_provenance"
> &
  Partial<DungeonFeatureShapes> & {
    ai_provenance?: AiProvenance | null;
  };
export type DungeonFeatureUpdate = Partial<DungeonFeatureInsert>;

/** A Grimoire-authored dungeon feature (#1060), as `library_dungeon_features` holds it: the content columns of `DungeonFeature`, none of the ownership. Text ids, never a uuid. */
export type LibraryDungeonFeature = Omit<Tables<"library_dungeon_features">, DungeonFeatureShapeKey> &
  DungeonFeatureShapes;

/** Anything a feature picker or list can hold: the DM's own or the library's. */
export type DungeonFeatureEntry = DungeonFeature | LibraryDungeonFeature;

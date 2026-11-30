// ── Prep material anchored to a room (#788, epic #780) ───────────────────────
//
// A row places one piece of reusable prep material — a trap, a dungeon
// feature, a roll table, a loot table or a notice board — inside a location. It is a
// many-to-many join, not a `location_id` column on each of those tables:
// a trap template may sit in several rooms, and `dungeon_features` in
// particular carries no `campaign_id` at all (it's a user-scoped catalogue),
// so a single-location column would make a reusable fixture single-use.
//
// Exactly one of the seven `*_id` columns (the two `library_*` ones are #1060, `notice_board_id` is #1064) is set — a real FK each, not a
// polymorphic (kind, ref_id) pair — enforced by the
// `location_placements_one_target` check constraint. There is deliberately
// no `kind` column in the database; `placementKind` below derives it for
// display so the two shapes can never drift apart.

import type { CellKey } from "./dungeonMap.types.ts";
import type { Tables, TablesInsert } from "./database.generated.ts";

/**
 * A placement, as `location_placements` holds it. Column notes:
 *
 * - `library_trap_id` / `library_dungeon_feature_id`: library trap or feature
 *   (#1060), referenced and not copied. They join the exclusive arc.
 * - `notice_board_id`: a notice board hanging at this place (#1064). A board
 *   belongs to one campaign and the policy only allows a place in that
 *   campaign.
 * - `note`: DM note on what this entry is doing in this room, e.g. "triggers
 *   the portcullis at the far end".
 * - `source_cell_key`: which cell of the site's plan this was drawn on (`"x,y"`,
 *   the map's own cell space). Null means added from the room sheet; it draws
 *   on the room. The cell wins on position, the room wins on membership (#868).
 *
 * What the columns mean beyond their type:
 * - `library_trap_id`: Library trap / feature (#1060): referenced, not copied. Join the exclusive arc.
 */
export type LocationPlacement = Omit<Tables<"location_placements">, "source_cell_key"> & {
  source_cell_key: CellKey | null;
};

export type LocationPlacementInsert = Omit<
  TablesInsert<"location_placements">,
  "id" | "user_id" | "created_at" | "updated_at" | "source_cell_key"
> & {
  source_cell_key?: CellKey | null;
};

/** A re-anchor (#868 Publish to Atlas) moves a placement to the room that now holds its cell: the only path that ever changes `location_id` after insert. */
export type LocationPlacementUpdate = Partial<
  Pick<LocationPlacementInsert, "note" | "sort_order" | "source_cell_key" | "location_id">
>;

export const LOCATION_PLACEMENT_KINDS = [
  "trap",
  "dungeon_feature",
  "roll_table",
  "loot_table",
  "notice_board",
] as const;
export type LocationPlacementKind = (typeof LOCATION_PLACEMENT_KINDS)[number];

export const LOCATION_PLACEMENT_KIND_LABELS: Record<LocationPlacementKind, string> = {
  trap: "Trap",
  dungeon_feature: "Feature",
  roll_table: "Roll Table",
  loot_table: "Loot Table",
  notice_board: "Notice Board",
};

/**
 * Which of the seven exclusive-arc FK columns is set on a row. The database
 * enforces exactly one via `location_placements_one_target`
 * (`num_nonnulls(...) = 1`), so this always resolves for a row that actually
 * came from the table — the thrown branch only fires for a malformed literal
 * assembled by a bug in this codebase, never for anything the database
 * could actually return.
 */
export function placementKind(
  row: Pick<
    LocationPlacement,
    "trap_id" | "dungeon_feature_id" | "roll_table_id" | "loot_table_id" | "library_trap_id" | "library_dungeon_feature_id" | "notice_board_id"
  >,
): LocationPlacementKind {
  if (row.trap_id || row.library_trap_id) return "trap";
  if (row.dungeon_feature_id || row.library_dungeon_feature_id) return "dungeon_feature";
  if (row.roll_table_id) return "roll_table";
  if (row.loot_table_id) return "loot_table";
  if (row.notice_board_id) return "notice_board";
  throw new Error("location_placements row has no target set (violates location_placements_one_target)");
}

// What a restore does with the rows that tie records to Atlas places (#1450):
// `location_placements` and `location_roads`. Both point at rows by id, so each
// id is moved onto its restored copy. A target the backup does not carry is
// kept only when it is the restorer's own account-wide library entry: anything
// else would be refused by the insert policy and fail the whole restore.
import type { IdMap } from "@/lib/campaign/campaignSerialization";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

/** The placement columns that name a row a restorer may keep outside the campaign, with the table of each. */
export const PLACEMENT_LIBRARY_TARGETS = {
  trap_id: "traps",
  dungeon_feature_id: "dungeon_features",
  roll_table_id: "roll_tables",
  loot_table_id: "loot_tables",
} as const;

/** The ids placements and roads name in `column` that the backup does not carry. */
export function uncarriedIds(rows: readonly Row[], column: string, idMap: IdMap): string[] {
  const ids = rows.map((row) => row[column]).filter((id): id is string => typeof id === "string" && !idMap.has(id));
  return [...new Set(ids)];
}

/** The restored id of a target: its copy, itself when it is the restorer's own, else nothing. */
function target(id: unknown, idMap: IdMap, own: ReadonlySet<string>): string | null {
  if (typeof id !== "string") return null;
  return idMap.get(id) ?? (own.has(id) ? id : null);
}

/**
 * Placements on the restored places. One whose place or target did not come over
 * is left out. A shared-library slug (`library_trap_id`,
 * `library_dungeon_feature_id`) is global and rides along unchanged.
 */
export function restoredPlacements(rows: readonly Row[], idMap: IdMap, own: ReadonlySet<string>, userId: string): Row[] {
  const columns = [...Object.keys(PLACEMENT_LIBRARY_TARGETS), "notice_board_id"];
  return rows.flatMap((row) => {
    const locationId = idMap.get(row.location_id as string);
    if (!locationId) return [];
    const placed: Row = { ...row, id: idMap.get(row.id as string), location_id: locationId, user_id: userId };
    for (const column of columns) {
      if (row[column] == null) continue;
      placed[column] = target(row[column], idMap, own);
      if (placed[column] === null) return [];
    }
    return [placed];
  });
}

/** Roads between restored places. A road keeps its way when its roll table did not come over. */
export function restoredRoads(rows: readonly Row[], idMap: IdMap, own: ReadonlySet<string>, campaignId: string, userId: string): Row[] {
  return rows.flatMap((row) => {
    const from = idMap.get(row.from_location_id as string);
    const to = idMap.get(row.to_location_id as string);
    if (!from || !to) return [];
    return [{
      ...row,
      id: idMap.get(row.id as string),
      campaign_id: campaignId,
      user_id: userId,
      from_location_id: from,
      to_location_id: to,
      roll_table_id: target(row.roll_table_id, idMap, own),
    }];
  });
}

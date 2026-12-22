/**
 * The phone's place list, one level at a time (#1460, design 13 frame 19: "Phone: the place list, one level at a
 * time"). Pure over the Atlas index: which level opens, what its rows are, and where "up" goes. `null` is the top
 * level, the places with no parent.
 */
import { ancestorPath, type AtlasIndex, type AtlasRow } from "./tree";
import type { LocationSummary } from "@/types/location.types";

/** Rows shown before "N more" (frame 19 cuts Redbrook's 34 at eight). */
export const LEVEL_ROWS_SHOWN = 8;

/**
 * The level the list opens on: the place on the table when it has places inside, else the level it stands in, so the
 * DM lands beside what they are looking at. An unknown place, or none, is the top level.
 */
export function openingLevel(index: AtlasIndex, placeId: string | null): string | null {
  const place = placeId ? index.byId.get(placeId) : undefined;
  if (!place) return null;
  if (index.childIds.has(place.id)) return place.id;
  return parentLevel(index, place.id);
}

/** The level above `levelId`: its parent, or the top level when it has none the list can resolve. */
export function parentLevel(index: AtlasIndex, levelId: string): string | null {
  const parentId = index.byId.get(levelId)?.parent_id;
  return parentId && parentId !== levelId && index.byId.has(parentId) ? parentId : null;
}

/** Everything in a level, as the tree's rows (depth 0: a level does not nest). */
export function levelRows(index: AtlasIndex, levelId: string | null): AtlasRow[] {
  const ids = levelId === null ? index.rootIds : (index.childIds.get(levelId) ?? []);
  return ids.flatMap((id) => {
    const loc = index.byId.get(id);
    if (!loc) return [];
    return [{
      loc,
      depth: 0,
      hasChildren: index.childIds.has(id),
      descendantCount: index.descendantCount.get(id) ?? 0,
    }];
  });
}

/** The first `limit` rows, and how many the foot's "N more" stands for. */
export function cutRows<T>(rows: readonly T[], limit = LEVEL_ROWS_SHOWN): { shown: T[]; more: number } {
  return { shown: rows.slice(0, limit), more: Math.max(0, rows.length - limit) };
}

/** Root-to-level chain for the breadcrumb beside "Up"; empty at the top level. */
export function levelTrail(index: AtlasIndex, levelId: string | null): LocationSummary[] {
  return levelId === null ? [] : ancestorPath(index, levelId);
}

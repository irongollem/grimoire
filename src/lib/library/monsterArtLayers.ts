// Pure art-layer rules for library monsters, in a module the edge functions can import (relative `.ts` imports only, see
// `src/rules/edgeImportable.test.ts`): the browser's reads (`useLibraryArtOverrides.ts`) and the server's fight roster
// (`supabase/functions/_shared/fightRoster.ts`) apply the same override, so it lives once.
import type { Monster } from "../../types/monster.types.ts";

export interface LibraryArtEntry {
  image_url: string | null;
  cutout_url: string | null;
  portrait_focal_point: { x: number; y: number } | null;
}

export interface LibraryArtMap {
  [entryId: string]: LibraryArtEntry;
}

export interface LibraryArtRow {
  entry_id: string;
  image_url: string | null;
  cutout_url: string | null;
  portrait_focal_point: { x: number; y: number } | null;
}

export const ART_OVERRIDE_COLUMNS = "entry_id, image_url, cutout_url, portrait_focal_point";

/**
 * A person's own overrides (`library_art_overrides`, one kind of them) keyed by the library id they sit over. The library row
 * itself already carries the picture, cutout and focal point, so there is one layer left and `withLibraryArt` lays it on.
 */
export function overridesByEntry(rows: readonly LibraryArtRow[]): LibraryArtMap {
  const map: LibraryArtMap = {};
  for (const row of rows) {
    map[row.entry_id] = { image_url: row.image_url, cutout_url: row.cutout_url, portrait_focal_point: row.portrait_focal_point };
  }
  return map;
}

/**
 * Applies a person's override onto a shared (library) monster row, per
 * field (override ?? row) — an art field the override leaves null falls back to the row's own
 * value rather than blanking it. Pure so it's usable both by
 * `useMonsterWithArt` (a live shared row) and by the Scriptorium embed
 * fetcher (`useEntityEmbedData.ts`), which needs the exact same merge without
 * paying for a second copy of it.
 */
export function withLibraryArt<T extends Pick<Monster, "image_url" | "cutout_url" | "portrait_focal_point">>(
  row: T,
  art: LibraryArtEntry | undefined,
): T {
  if (!art) return row;
  return {
    ...row,
    image_url: art.image_url ?? row.image_url,
    cutout_url: art.cutout_url ?? row.cutout_url,
    portrait_focal_point: art.portrait_focal_point ?? row.portrait_focal_point,
  };
}

/**
 * `withLibraryArt` over a list of library rows, keyed by row id. The monster
 * grids render portraits too, so they merge the same layers the detail view
 * does: without this a DM's focal point or private picture showed in the
 * modal and not on the card (#955). Rows without an entry, or a map that has
 * not loaded yet, come back unchanged.
 */
export function withLibraryArtAll<T extends Pick<Monster, "id" | "image_url" | "cutout_url" | "portrait_focal_point">>(
  rows: readonly T[],
  artMap: LibraryArtMap | undefined,
): T[] {
  if (!artMap) return [...rows];
  return rows.map((row) => withLibraryArt(row, artMap[row.id]));
}

import type { Monster } from "../../types/monster.types.ts";

/**
 * A `library_monsters` row as a `Monster`.
 *
 * A shared row belongs to no user and no campaign. Its picture, cutout and focal
 * point are on the row itself; a DM's own override (`library_art_overrides`) is
 * laid over them by `withLibraryArt`. Five call sites used to cast the raw row
 * straight to `Monster`, each filling in a different subset of these fields,
 * and the cast hid that `cutout_url` came back undefined rather than null (#917):
 * the null is a default under the row, so a row read without the column still has one.
 */
export function libraryMonsterRow(row: object): Monster {
  return { user_id: "", campaign_id: null, is_shared: true, cutout_url: null, ...row } as Monster;
}

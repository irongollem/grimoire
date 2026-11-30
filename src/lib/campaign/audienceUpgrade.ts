import { audienceFromLatch, nobodyAudience } from "@/lib/reveal";
import type { AudienceValue } from "@/types/audience.types";

/**
 * The audience of a row of one of the tables that hold the pair (the eight world tables of #1292 PR 6b: NPCs,
 * places, factions, their two membership tables, deities, pantheons, world links; and notes, puzzle rooms, crafting
 * recipes, scriptorium documents and NPC memories of PR 6c) read from a backup or a `.grimoire` bundle, as the pair
 * the tables hold now. A file written before that held `player_visible_to` and the `shared_with_party` latch; those are
 * translated the way the migration translated the stored rows (`audienceFromLatch`) and both old keys are dropped,
 * so nothing downstream ever sees them. A row that already carries the pair keeps it. This is old data in
 * someone's hands being upgraded on the way in, not a second path through the app. Canon (`canon_entries`,
 * `canon_lore_passages`, the last tables to move, #1292 PR 6d) is carried by neither a backup nor a bundle, so no file
 * holds a canon row of the old shape and nothing here is for one.
 *
 * `mapIds` lets a restore remap the named characters onto the restored party's ids; a bundle, whose exporter's
 * party does not exist in the importer's account, clears the audience instead (`clearedAudience`).
 */
export function upgradedAudience<T extends Record<string, unknown>>(
  row: T,
  mapIds: (ids: string[]) => string[] = (ids) => ids,
): Omit<T, "player_visible_to" | "shared_with_party" | "audience" | "audience_members"> & AudienceValue {
  const { player_visible_to, shared_with_party, audience, audience_members, ...rest } = row;
  const value: AudienceValue =
    audience === "nobody" || audience === "party" || audience === "members"
      ? { audience, audience_members: Array.isArray(audience_members) ? (audience_members as string[]) : [] }
      : audienceFromLatch(player_visible_to as string[] | null | undefined, shared_with_party as boolean | null | undefined);
  return { ...rest, audience: value.audience, audience_members: mapIds(value.audience_members) } as never;
}

/**
 * A row of those tables with its audience reset to `nobody` and the old keys of an older file dropped: what a
 * bundle's importer gets, because the exporter's party does not exist in the importer's account.
 */
export function clearedAudience<T extends Record<string, unknown>>(
  row: T,
): Omit<T, "player_visible_to" | "shared_with_party" | "audience" | "audience_members"> & AudienceValue {
  const { player_visible_to: _visibleTo, shared_with_party: _latch, audience: _audience, audience_members: _members, ...rest } = row;
  return { ...rest, audience: "nobody", audience_members: [] } as never;
}

/**
 * `upgradedAudience` for a `scriptorium_documents` row, whose old text column `audience` ('dm' | 'players': who an
 * authored book is drawn for) was renamed `drawn_for` when the enum `audience` arrived (#1292 PR 6c). The two sets of
 * values are disjoint, so the value decides which shape the row has: `dm` / `players` is an older file (the text
 * moves to `drawn_for`, the enum comes from the latch), and `nobody` / `party` / `members` is the pair already.
 */
export function upgradedDocumentAudience<T extends Record<string, unknown>>(
  row: T,
  mapIds: (ids: string[]) => string[] = (ids) => ids,
): Omit<T, "player_visible_to" | "shared_with_party" | "audience" | "audience_members" | "drawn_for"> & AudienceValue & { drawn_for?: unknown } {
  const { drawn_for: drawnFor, ...rest } = row;
  const oldText = rest.audience === "dm" || rest.audience === "players" ? rest.audience : undefined;
  const kept = drawnFor ?? oldText;
  return { ...upgradedAudience(rest, mapIds), ...(kept === undefined ? {} : { drawn_for: kept }) } as never;
}

/** `clearedAudience` for a `scriptorium_documents` row: the same move of an older file's text `audience` to `drawn_for`. */
export function clearedDocumentAudience<T extends Record<string, unknown>>(
  row: T,
): Omit<T, "player_visible_to" | "shared_with_party" | "audience" | "audience_members" | "drawn_for"> & AudienceValue & { drawn_for?: unknown } {
  return { ...upgradedDocumentAudience(row), ...nobodyAudience() } as never;
}

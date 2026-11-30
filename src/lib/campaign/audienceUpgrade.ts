import { audienceFromLatch } from "@/lib/reveal";
import type { AudienceValue } from "@/types/audience.types";

/**
 * The audience of a row of one of the eight world tables (NPCs, places, factions, their two membership tables,
 * deities, pantheons, world links) read from a backup or a `.grimoire` bundle, as the pair the tables hold now
 * (#1292 PR 6b). A file written before that held `player_visible_to` and the `shared_with_party` latch; those are
 * translated the way the migration translated the stored rows (`audienceFromLatch`) and both old keys are dropped,
 * so nothing downstream ever sees them. A row that already carries the pair keeps it. This is old data in
 * someone's hands being upgraded on the way in, not a second path through the app.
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

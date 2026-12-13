import type { NpcListRow } from "@/types/npc.types";
import type { WorldLink } from "@/types/connections.types";

export interface NpcFilterCriteria {
  search: string;
  /** "all" or a status. */
  status: string;
  /** "all" or a relationship. */
  relationship: string;
  /** The picked place and every place inside it; null when no place is picked. */
  locationIds: ReadonlySet<string> | null;
  /** The NPCs tied to the picked character; null when none is picked. */
  connectedIds: ReadonlySet<string> | null;
}

/** An NPC is connected to a PC when a world link joins them, in either direction. */
export function connectedNpcIds(links: readonly Pick<WorldLink, "from_kind" | "from_id" | "to_kind" | "to_id">[], partyMemberId: string): Set<string> {
  const ids = new Set<string>();
  for (const l of links) {
    if (l.from_kind === "npc" && l.to_kind === "party_member" && l.to_id === partyMemberId) ids.add(l.from_id);
    else if (l.to_kind === "npc" && l.from_kind === "party_member" && l.from_id === partyMemberId) ids.add(l.to_id);
  }
  return ids;
}

/** The NPCs the list's filters leave, in the order given. */
export function filterNpcs(
  npcs: readonly NpcListRow[],
  criteria: NpcFilterCriteria,
  locationNames: ReadonlyMap<string, string>,
): NpcListRow[] {
  const q = criteria.search.trim().toLowerCase();
  const matches = (text: string | null | undefined) => text?.toLowerCase().includes(q) ?? false;
  return npcs.filter(
    (n) =>
      (!q ||
        matches(n.name) ||
        matches(n.disguise_name) ||
        matches(n.race) ||
        matches(n.occupation) ||
        (n.location_id !== null && matches(locationNames.get(n.location_id))) ||
        n.tags.some(matches)) &&
      (criteria.status === "all" || n.status === criteria.status) &&
      (criteria.relationship === "all" || n.relationship === criteria.relationship) &&
      (!criteria.locationIds || (n.location_id !== null && criteria.locationIds.has(n.location_id))) &&
      (!criteria.connectedIds || criteria.connectedIds.has(n.id)),
  );
}

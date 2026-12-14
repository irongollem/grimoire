/**
 * The builder's one-line account of who fights (#1437): the heroes, their levels, the companions by name, and
 * anyone benched, so nobody is left out without the line saying so.
 */
import { takesPartInCombat } from "@/lib/encounters/companionCombat";
import type { Companion } from "@/types/companion.types";
import type { PartyMember } from "@/types/party.types";

export interface PartyLine {
  heroes: number;
  /** "level 3", "levels 2 to 4", or null when no joining hero has a level. */
  levels: string | null;
  /** Names of the companions who fight. */
  companions: string[];
  /** Heroes and companions who could fight and do not. */
  benched: string[];
}

export function partyLine(
  party: readonly Pick<PartyMember, "id" | "name" | "level">[],
  companions: readonly Pick<Companion, "id" | "name" | "companion_type">[],
  partyMemberIds: readonly string[],
  companionIds: readonly string[],
): PartyLine {
  const joining = party.filter((m) => partyMemberIds.includes(m.id));
  const levels = joining.map((m) => m.level).filter((level) => level > 0);
  const low = Math.min(...levels);
  const high = Math.max(...levels);
  // A pet is never fielded, so it is neither joining nor benched.
  const fielded = companions.filter(takesPartInCombat);

  return {
    heroes: joining.length,
    levels: levels.length === 0 ? null : low === high ? `level ${low}` : `levels ${low} to ${high}`,
    companions: fielded.filter((c) => companionIds.includes(c.id)).map((c) => c.name),
    benched: [
      ...party.filter((m) => !partyMemberIds.includes(m.id)).map((m) => m.name),
      ...fielded.filter((c) => !companionIds.includes(c.id)).map((c) => c.name),
    ],
  };
}

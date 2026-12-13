/**
 * The test run ("Just me, a test run", #1437): a rehearsal the Dungeon Master plays end to end that leaves no trace.
 * Nothing is written to a character or companion sheet, the campaign's explored party, its map (fog, doors, explored
 * rooms), its chat, anyone's bestiary or an NPC, and no XP is given. Only the fight's own row moves. The server
 * (`encounter-command`) and the runner both ask here, so they cannot disagree.
 *
 * The rule: combat has begun by `start`, the only command that sets `started_at`, and no session was named. "No
 * session" alone is not enough: the AI table's fights have none either, begin with `start_combat`, and must keep
 * writing. A session started during a test run does not change the row, so the run stays a test run to its end.
 */
import type { RunCombatant } from "../../types/encounter.types.ts";
import type { PartyMember } from "../../types/party.types.ts";

export function isTestRun(fight: { started_at?: string | null; session_id?: string | null }): boolean {
  // `session_id` must be read and null: a projection that leaves the column out says nothing about the fight.
  return typeof fight.started_at === "string" && fight.session_id === null;
}

/**
 * A character's sheet as a test run has it. The runner reads hit points, conditions, death saves and beast form off
 * the sheet, which a test run never writes, so those are taken from the fight's own combatant instead. A member who
 * is not in the fight is returned as they are.
 */
export function sheetAsFought(member: PartyMember, combatants: readonly RunCombatant[]): PartyMember {
  const c = combatants.find((x) => x.type === "player" && x.party_member_id === member.id);
  if (c === undefined) return member;
  return {
    ...member,
    current_hp: c.hp,
    temp_hp: c.temp_hp ?? 0,
    conditions: c.conditions,
    death_save_successes: c.death_saves.successes,
    death_save_failures: c.death_saves.failures,
    wildshape_state: c.wildshape ?? null,
  };
}

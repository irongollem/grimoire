// The highest floor on a natural d20 the played character's own features can give the roll that was asked for (#911).
// The page sends a `floor` with its roll (Reliable Talent: 10), but a client's word cannot raise the die: `floor: 20` would
// pass every DC. The server works out what the character can have from the same engine the page asks (`askD20`), and the
// client's value only says "it applies", never above what was found here.

import { d20Subject } from "../../../../src/rules/d20.ts";
import { playerD20Extras, playerSkillCheck, type PlayerSheets } from "../../../../src/rules/fight/playerSheet.ts";
import { SKILLS, type SkillProficiencies } from "../../../../src/types/party.types.ts";
import type { D20Roll } from "../../../../src/systems/dnd5e/engine/effects.types.ts";
import { askD20 } from "../../../../src/systems/dnd5e/engine/resolve.ts";
import type { PendingRoll } from "./playerRoll.ts";

/** The highest floor this character's features give the pending roll (also counting a floor they could offer), or null when none. */
export function ownFloor(sheets: PlayerSheets, memberId: string, pending: PendingRoll): number | null {
  const member = sheets.members.find((m) => m.id === memberId);
  if (member === undefined) return null;
  // The sheet's own word on proficiency, which a Wild Shape form adds to (`playerSkillCheck`).
  const skillRoll = pending.skill === null ? null : playerSkillCheck(sheets, memberId, pending.skill as keyof SkillProficiencies)?.test;
  const proficient = skillRoll?.roll === "check" && skillRoll.proficient === true;
  const test: D20Roll =
    pending.kind === "save"
      ? { roll: "save", ability: pending.ability }
      : { roll: "check", ability: pending.ability, ...(pending.skill !== null && SKILLS.some((s) => s.key === pending.skill) ? { skill: pending.skill as never } : {}), proficient };
  const answer = askD20(d20Subject({ conditions: [], ...playerD20Extras(sheets, memberId) }), { ruleset: member.ruleset, test });
  const floors = [answer.floor, ...answer.offers.map((o) => (o.effect.kind === "d20_floor" ? o.effect.min_die : null))].filter((f): f is number => f !== null);
  return floors.length === 0 ? null : Math.max(...floors);
}

/** What the roll's floor comes to: the client's value where the character has a floor, never above it; none where they have none. */
export function boundedFloor(claimed: number | undefined, own: number | null): number | undefined {
  if (claimed === undefined || own === null) return undefined;
  return Math.min(claimed, own);
}

/** The floor to score a roll with. The character's rows are read only when the answer carries a floor; a failed read throws. */
export async function trustedFloor(
  load: (memberIds: string[]) => Promise<PlayerSheets>,
  memberId: string | null,
  pending: PendingRoll,
  claimed: number | undefined,
): Promise<number | undefined> {
  if (claimed === undefined || memberId === null) return undefined;
  return boundedFloor(claimed, ownFloor(await load([memberId]), memberId, pending));
}

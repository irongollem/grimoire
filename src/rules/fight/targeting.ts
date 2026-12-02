// Targeting facts a fight needs from a combatant: the AC it is attacked at, whether two are within 5 feet, the stat
// block its typed defenses are read from. Pure and edge-importable (relative `.ts` imports only); the runner's UI and
// the server's fight resolution both read it.
import { combatantFootprint } from "../../lib/battlemap/tokenFootprint.ts";
import type { RunCombatant } from "../../types/encounter.types.ts";
import type { Companion } from "../../types/companion.types.ts";
import type { Monster } from "../../types/monster.types.ts";
import type { NpcListRow } from "../../types/npc.types.ts";
import type { Defenses, SrdConditionName } from "../../types/statBlock.types.ts";
import type { DefenseBlock } from "./creatureDefenses.ts";
import { boonArmorClass } from "./boons.ts";
import { armorClassWithEvents } from "./fightEffects.ts";
import { boxesWithinFiveFeet } from "./terrain/sight.ts";

/**
 * The number in a monster's printed AC ("15", "15 (natural armor)", "13 (hide armor), 15 with shield"), or null when there is
 * none. A stat block's AC is text until #1305 makes it data; this is the one small reader of it, and it is for monsters:
 * an item's armour is `Item.armor`, never read from text.
 */
export function monsterArmorClass(ac: string): number | null {
  const m = ac.match(/\d+/);
  return m ? Number(m[0]) : null;
}

/**
 * The AC a combatant is attacked at, as the runner shows it: a party member's
 * live sheet AC (the combatant's own copy goes stale the moment the player dons
 * a shield), the beast's AC in Wild Shape, else the combatant's printed AC.
 * `sheet` is the party member's row, when the combatant is one.
 */
export function effectiveArmorClass(c: RunCombatant, sheet?: { ac: number; beastAc: string | null }): string {
  if (c.type === "player" && sheet) return sheet.beastAc ?? String(sheet.ac);
  return c.wildshape?.beast_ac ?? c.ac;
}

/**
 * The AC an attack on this combatant rolls against, boons included (Shield of Faith), counted once: what `armorClassFor` answers.
 * A party member's `sheet.ac` is the sheet's own number worked out with the combatant's conditions, so it already carries them; a
 * printed AC (a monster's, an NPC's, the form a character is Wild Shaped into) takes them on top. Null when the printed AC has no number.
 */
export function attackedArmorClass(c: RunCombatant, sheet?: { ac: number; beastAc: string | null }): number | null {
  const base = armorClassWithoutEvents(c, sheet);
  return base === null ? null : armorClassWithEvents(base, c);
}

function armorClassWithoutEvents(c: RunCombatant, sheet?: { ac: number; beastAc: string | null }): number | null {
  if (c.type === "player" && sheet && sheet.beastAc === null) return sheet.ac;
  const printed = monsterArmorClass(effectiveArmorClass(c, sheet));
  return printed === null ? null : printed + boonArmorClass(c.conditions);
}

/**
 * Whether two combatants are within 5 feet of each other, from their grid
 * placement (5 ft per cell, diagonals count the same as straight lines). True
 * when the gap between their footprints is less than one cell: they touch,
 * overlap, or stand in neighbouring squares. A Tiny creature's box is half a
 * cell, so a Tiny in the near half of a square is still next to the Medium
 * beside it. Null when either is not on the map, so the caller asks the DM
 * instead of guessing.
 */
export function withinFiveFeet(a: RunCombatant, b: RunCombatant): boolean | null {
  if (!a.position || !b.position) return null;
  return boxesWithinFiveFeet({ anchor: a.position, footprint: combatantFootprint(a) }, { anchor: b.position, footprint: combatantFootprint(b) });
}

export interface DefenseLookup {
  monsters: Monster[];
  npcs: NpcListRow[];
  companions: Companion[];
  /** The stat block of the Wild Shape form with this monster id, or null when it has not been read. */
  form: (monsterId: string) => DefenseBlock | null;
}

/**
 * The stat block whose printed defenses a combatant takes into a fight: the one it was spawned from, or, for a character in
 * a Wild Shape form, the form's. A character in its own shape has none to read: what it resists comes from its features, gear
 * and conditions through the rule engine (`creatureDefenses`), which is the only thing that turns these blocks into defenses.
 */
export function defenseBlockOf(c: RunCombatant, lookup: DefenseLookup): DefenseBlock | null {
  if (c.monster_id) return lookup.monsters.find((m) => m.id === c.monster_id)?.stat_block ?? null;
  if (c.npc_id) return lookup.npcs.find((n) => n.id === c.npc_id)?.stat_block ?? null;
  if (c.companion_id) return lookup.companions.find((x) => x.id === c.companion_id)?.stat_block ?? null;
  if (c.wildshape) return lookup.form(c.wildshape.monster_id);
  return null;
}

/** Splits conditions an action would impose into the ones that land and the ones the target is immune to. */
export function filterImmuneConditions(
  conditions: SrdConditionName[],
  defenses: Defenses,
): { apply: SrdConditionName[]; immune: SrdConditionName[] } {
  const immune = conditions.filter((name) => defenses.condition_immunities.includes(name));
  return { apply: conditions.filter((name) => !immune.includes(name)), immune };
}

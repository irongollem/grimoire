/**
 * Who holds which applied event (#911 wave 7), read off the combatants as they are. Apart from `fightEffects.ts` so a screen that only
 * lists them (every player's, through the live fight) does not load the rule engine for it.
 */
import type { PassiveEffect } from "../../systems/dnd5e/engine/effects.types.ts";
import type { FightEffectOnCombatant, RunCombatant } from "../../types/encounter.types.ts";

/** One applied event still on the board: who carries it, so the DM can end it for all of them at once. */
export interface HeldFightEffect {
  id: string;
  label: string;
  /** The names of the combatants carrying it, in roster order. */
  names: string[];
}

/** The distinct applied events across `combatants`, in the order they were first met. */
export function heldFightEffects(combatants: readonly Pick<RunCombatant, "name" | "fight_effects">[]): HeldFightEffect[] {
  const byId = new Map<string, HeldFightEffect>();
  for (const c of combatants) {
    for (const fx of c.fight_effects ?? []) {
      const held = byId.get(fx.id);
      if (held === undefined) byId.set(fx.id, { id: fx.id, label: fx.label, names: [c.name] });
      else held.names.push(c.name);
    }
  }
  return [...byId.values()];
}

/**
 * What each character holds from the fight, by party member id, from the players' projection of the fight: it gives the rules of an
 * effect only for characters the caller plays (an entry without `effects` is a name for the others' and is left out here). Raw: the
 * effects are parsed when they are merged (`fightEffectExtras`).
 */
export function heldEffectsByMember(
  combatants: readonly { party_member_id?: string; fight_effects?: readonly { id: string; label?: string | null; effects?: unknown }[] }[],
): Record<string, FightEffectOnCombatant[]> {
  const out: Record<string, FightEffectOnCombatant[]> = {};
  for (const c of combatants) {
    if (c.party_member_id === undefined) continue;
    const mine: FightEffectOnCombatant[] = [];
    for (const fx of c.fight_effects ?? []) {
      if (!Array.isArray(fx.effects)) continue;
      const label = fx.label === undefined || fx.label === null ? "An effect at this table" : fx.label;
      mine.push({ id: fx.id, label, shown: fx.label !== undefined && fx.label !== null, effects: fx.effects as PassiveEffect[] });
    }
    if (mine.length > 0) out[c.party_member_id] = mine;
  }
  return out;
}

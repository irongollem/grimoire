/**
 * What an applied event does to a combatant (#911 wave 7), as the rule engine reads it. The effects live on the combatant
 * (`fight_effects`) until the DM ends them or the fight does; they are never written to a sheet. Every question the fight asks of a
 * creature (its d20s, its speed, its defenses, its hit point maximum, the armour class it is attacked at) merges them in through
 * here, so the browser, the AI table and the fight server answer the same. Pure and edge-importable.
 */
import type { PassiveEffect, Sourced } from "../../systems/dnd5e/engine/effects.types.ts";
import type { AppliedCondition } from "../../types/condition.types.ts";
import type { FightEffectOnCombatant, RunCombatant } from "../../types/encounter.types.ts";
import { composeAc, holds } from "../../systems/dnd5e/engine/compose.ts";
import { d20Subject } from "../d20.ts";
import { parsePassive } from "../features/parsePassive.ts";

/**
 * The engine's effects for what a combatant carries from the fight, each sourced to its event ("Poison gas"). The database serves a
 * DM's JSON, so an effect that does not parse is left out, never thrown: the rest still apply.
 */
export function fightEffectExtras(c: Pick<RunCombatant, "fight_effects">): Sourced[] {
  const out: Sourced[] = [];
  for (const held of c.fight_effects ?? []) {
    const parsed = parsePassive(held.effects, []);
    if (parsed === null) continue;
    for (const effect of parsed) out.push({ effect, source: { kind: "event", id: held.id, label: held.label } });
  }
  return out;
}

/**
 * `creature` with what the fight's events do to `c`: their effects joined to its custom rules (the engine's `extra`), and the conditions
 * they impose counted among its conditions, so a reader of the bare list (Dodge, incapacitated) and the engine judge the same
 * creature. Returns the same object when the combatant holds none, so a fight without events pays nothing.
 */
export function withFightEffects<T extends { rules?: readonly Sourced[]; conditions: readonly AppliedCondition[] }>(creature: T, c: Pick<RunCombatant, "fight_effects">): T {
  if (c.fight_effects === undefined || c.fight_effects.length === 0) return creature;
  const extras = fightEffectExtras(c);
  if (extras.length === 0) return creature;
  return Object.assign({}, creature, {
    rules: [...(creature.rules === undefined ? [] : creature.rules), ...extras],
    conditions: [...effectiveConditions({ conditions: creature.conditions, fight_effects: c.fight_effects })],
  });
}

/**
 * The conditions a combatant counts as having for a question that reads only a list of them (does it auto-fail a Dexterity save, is it
 * incapacitated): the ones it holds, and those an applied event imposes (a `condition` effect). Used only for judging, never stored: ending the
 * event takes the condition away without a trace on the creature. An effect that waits on a `when` is not read here (the engine
 * judges those in its own questions); a condition the creature already has is not added twice.
 */
export function effectiveConditions(c: { conditions: readonly AppliedCondition[]; fight_effects?: RunCombatant["fight_effects"] }): readonly AppliedCondition[] {
  if (c.fight_effects === undefined || c.fight_effects.length === 0) return c.conditions;
  const imposed = new Map<string, AppliedCondition>();
  for (const { effect } of fightEffectExtras(c)) {
    if (!isImposedCondition(effect)) continue;
    const held = c.conditions.find((x) => x.name === effect.name);
    const already = imposed.get(effect.name);
    if (held !== undefined && (effect.level === undefined || (held.level === undefined ? 1 : held.level) >= effect.level)) continue;
    if (already !== undefined && (effect.level === undefined || already.level === undefined || already.level >= effect.level)) continue;
    imposed.set(effect.name, { name: effect.name, ...(effect.level === undefined ? {} : { level: effect.level }) });
  }
  if (imposed.size === 0) return c.conditions;
  const names = new Set(imposed.keys());
  return [...c.conditions.filter((x) => !names.has(x.name)), ...imposed.values()];
}

function isImposedCondition(effect: PassiveEffect): effect is Extract<PassiveEffect, { kind: "condition" }> {
  return effect.kind === "condition" && effect.side !== "against" && effect.when === undefined;
}

/**
 * The armour class `c` is attacked at once the fight's applied events are on it: `ac` is what it was attacked at without them (a
 * printed AC with its boons, or a character's own worked out from its sheet), taken as the base the engine's composition
 * starts from, so an event's `ac_base` competes with it, its `ac_bonus` adds and its `ac_floor` lifts. A combatant holding none gets
 * `ac` back unchanged. An effect with a `when` is not read: a creature's gear is not known here.
 */
export function armorClassWithEvents(ac: number, c: Pick<RunCombatant, "fight_effects">): number {
  if (c.fight_effects === undefined || c.fight_effects.length === 0) return ac;
  const subject = {
    ...d20Subject({ conditions: [] }),
    armor: "none" as const,
    wornArmor: { label: "Armour class", base: ac, dexCap: "none" as const },
  };
  const effects = fightEffectExtras(c).filter(({ effect }) => (effect.kind === "ac_base" || effect.kind === "ac_bonus" || effect.kind === "ac_floor") && effect.side !== "against" && holds(effect.when, subject));
  return effects.length === 0 ? ac : composeAc(effects, subject).value;
}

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

/**
 * Four optional rules that wait for the DM like an event does (#911 wave 10b): Massive Damage, Morale and Lingering Injuries each add a
 * `PendingEvent` to the fight when what they watch for happens. They add no card, no column and no command of their own: the waiting
 * card, the players' saves, Apply and Skip are the ones a scripted event uses (`fightPending.ts`), and what an applied note leaves on a
 * creature is a `fight_effects` entry that ends with the fight or the DM's End.
 *
 * Judged by `applyFightCommand` after each command, from the fight before and after it, so the DM's browser and the `encounter-command`
 * function reach the same cards from the same command. Nothing here rolls a die. Ids are worked out from the fight alone.
 * What has asked already is kept in `eventsFired` as `rule:morale:...` entries, so nothing new is stored.
 *
 * Pure and edge-importable.
 */
import type { PendingEvent, RunCombatant } from "../../types/encounter.types.ts";
import type { PassiveEffect } from "../../systems/dnd5e/engine/effects.types.ts";
import type { FightCommand } from "./fightCommands.ts";
import type { FightDeps } from "./fightEvents.ts";
import type { FightState } from "./fightState.ts";
import { isOpposition, nextPendingId } from "./fightPending.ts";
import { combatantHpMax } from "../hpMax.ts";
import { tacticalProfile } from "./tactics/profile.ts";
import type { MonsterStatBlock, MonsterType } from "../../types/monster.types.ts";

const MASSIVE_DC = 15;
const MORALE_DC = 10;
/** A creature of animal wits or less is mindless for the Morale rule (DMG: "mindless creatures"). */
const MINDLESS_INTELLIGENCE = 3;

const note = (text: string): PassiveEffect[] => [{ kind: "note", text }];

/** Worded for this app, not copied from the DMG table. */
const SYSTEM_SHOCK = "System Shock: roll a d10 on the System Shock table";
const MORALE_BREAKS = "Breaks: it flees, surrenders or is frightened, as you decide";
const LINGERING = "A lasting injury: roll on your table's injuries";

const moraleHalfKey = (id: string) => `rule:morale:half:${id}`;
const moraleAllyKey = (id: string) => `rule:morale:ally:${id}`;

/** The stat block and creature type a creature is read by: its monster's or its NPC's. Null when the fight has no block for it (a companion, an NPC without one). */
function blockOf(c: RunCombatant, deps: Pick<FightDeps, "monsters" | "npcs">): { block: MonsterStatBlock; kind: MonsterType | null } | null {
  if (c.monster_id) {
    const row = deps.monsters.find((m) => m.id === c.monster_id);
    return row === undefined ? null : { block: row.stat_block, kind: row.monster_type };
  }
  if (c.npc_id) {
    const block = deps.npcs.find((n) => n.id === c.npc_id)?.stat_block;
    return block === undefined || block === null ? null : { block, kind: null };
  }
  return null;
}

/**
 * Whether the Morale rule leaves a creature out: the mindless (Intelligence 3 or less), a creature that cannot be frightened, and one
 * whose morale says it never yields, which the tactics derive for the undead, constructs, oozes and plants and read from a DM's own "fights
 * to the death" (`tacticalProfile`), so the fight's two morale rules agree on who is exempt.
 * A creature whose block the fight cannot read is asked: nothing says it is exempt.
 */
function leftOutOfMorale(c: RunCombatant, deps: Pick<FightDeps, "monsters" | "npcs">): boolean {
  const read = blockOf(c, deps);
  if (read === null) return false;
  const { block, kind } = read;
  if (block.int <= MINDLESS_INTELLIGENCE) return true;
  if (block.defenses?.condition_immunities?.includes("Frightened") === true) return true;
  return tacticalProfile(block, kind).morale.then === "fight_on";
}

const alive = (c: RunCombatant) => c.hp > 0;

function card(id: string, over: Pick<PendingEvent, "event_id" | "label" | "shown" | "instance_ids" | "save" | "effects">): PendingEvent {
  return { id, asked: false, results: {}, ...over };
}

/** The cards the command called for, and the memory of what has asked. */
function judge(before: FightState, after: FightState, command: FightCommand, deps: Pick<FightDeps, "monsters" | "npcs">): { cards: PendingEvent[]; fired: string[] } {
  const { rules } = after;
  const cards: PendingEvent[] = [];
  const fired: string[] = [];
  // The ids this command has already used, so two cards of one kind in one command do not take the same number.
  const view = (): Pick<FightState, "pendingEvents" | "combatants"> => ({ pendingEvents: [...after.pendingEvents, ...cards], combatants: after.combatants });
  const was = new Map(before.combatants.map((c) => [c.instance_id, c]));
  const damage = command.type === "adjust_hp" && command.delta < 0 ? -command.delta : 0;

  // MASSIVE DAMAGE: one source, one creature, half its maximum or more, and it is still on its feet.
  if (rules.massive_damage && command.type === "adjust_hp" && damage > 0) {
    const now = after.combatants.find((c) => c.instance_id === command.instanceId);
    const then = was.get(command.instanceId);
    if (now && then && alive(then) && alive(now)) {
      const max = combatantHpMax(now, after.ruleset);
      if (max > 0 && damage * 2 >= max) {
        cards.push(card(nextPendingId(view(), `rule:massive:${now.instance_id}`), {
          event_id: "rule:massive",
          label: `Massive damage: ${now.name}`,
          shown: now.type === "player",
          instance_ids: [now.instance_id],
          save: { ability: "con", dc: MASSIVE_DC },
          effects: note(SYSTEM_SHOCK),
        }));
      }
    }
  }

  // LINGERING INJURIES: a character takes a critical hit's damage, or is reduced to 0. One card per command.
  if (rules.lingering_injuries && command.type === "adjust_hp" && damage > 0) {
    const now = after.combatants.find((c) => c.instance_id === command.instanceId);
    const then = was.get(command.instanceId);
    if (now && then && now.type === "player" && (command.critical === true || (alive(then) && !alive(now)))) {
      cards.push(card(nextPendingId(view(), `rule:lingering:${now.instance_id}`), {
        event_id: "rule:lingering",
        label: `Lingering injury: ${now.name}`,
        shown: true,
        instance_ids: [now.instance_id],
        save: null,
        effects: note(LINGERING),
      }));
    }
  }

  // MORALE: below half, once per creature; and an ally slain, once per creature however many fall.
  if (rules.morale) {
    const asked = new Set<string>();
    const memory = new Set(after.eventsFired);
    const ready = (c: RunCombatant) => isOpposition(c) && c.bystander !== true && alive(c) && !leftOutOfMorale(c, deps);
    for (const now of after.combatants) {
      const then = was.get(now.instance_id);
      if (!then || !ready(now) || memory.has(moraleHalfKey(now.instance_id))) continue;
      const max = combatantHpMax(now, after.ruleset);
      if (max > 0 && then.hp * 2 >= combatantHpMax(then, before.ruleset) && now.hp * 2 < max) {
        asked.add(now.instance_id);
        fired.push(moraleHalfKey(now.instance_id));
        cards.push(card(moraleHalfKey(now.instance_id), {
          event_id: "rule:morale",
          label: `Morale: ${now.name}`,
          shown: false,
          instance_ids: [now.instance_id],
          save: { ability: "wis", dc: MORALE_DC },
          effects: note(MORALE_BREAKS),
        }));
      }
    }
    const slain = after.combatants.filter((c) => {
      const then = was.get(c.instance_id);
      return then !== undefined && c.type !== "player" && alive(then) && !alive(c);
    });
    if (slain.length > 0) {
      const factions = new Set(slain.map((c) => c.faction_id));
      const listening = after.combatants.filter((c) => factions.has(c.faction_id) && ready(c) && !asked.has(c.instance_id) && !memory.has(moraleAllyKey(c.instance_id)));
      const id = moraleAllyKey(slain[0].instance_id);
      if (listening.length > 0 && ![...after.pendingEvents, ...cards].some((p) => p.id === id)) {
        for (const c of listening) fired.push(moraleAllyKey(c.instance_id));
        cards.push(card(id, {
          event_id: "rule:morale",
          label: listening.length === 1 ? `Morale: ${listening[0].name}` : "Morale: an ally has fallen",
          shown: false,
          instance_ids: listening.map((c) => c.instance_id),
          save: { ability: "wis", dc: MORALE_DC },
          effects: note(MORALE_BREAKS),
        }));
      }
    }
  }
  return { cards, fired };
}

/**
 * The fight after `command` with the rules' cards added. Nothing before combat has started, nothing for a rule that is off, and the
 * same state back when nothing came up.
 */
export function withRuleEvents(before: FightState, after: FightState, command: FightCommand, deps: Pick<FightDeps, "monsters" | "npcs">): FightState {
  if (!before.started || !after.started) return after;
  const { rules } = after;
  if (!rules.massive_damage && !rules.morale && !rules.lingering_injuries) return after;
  const { cards, fired } = judge(before, after, command, deps);
  if (cards.length === 0) return after;
  return { ...after, pendingEvents: [...after.pendingEvents, ...cards], eventsFired: [...after.eventsFired, ...fired] };
}

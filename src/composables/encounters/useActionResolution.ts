import { toValue, type MaybeRefOrGetter } from "vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import type { RollMode } from "@/systems/dnd5e/dice/rollMode";
import { attackedArmorClass, type DefenseLookup } from "@/rules/fight/targeting";
import { combatantDefenses, combatantDefensesWithSources } from "@/rules/fight/resolution/combatantDefenses";
import type { CreatureDefenses } from "@/rules/fight/creatureDefenses";
import { useParty } from "@/composables/party/useParty";
import { gearSettled } from "@/composables/party/d20Gear";
import { useArmorClass } from "@/composables/party/useArmorClass";
import { useCampaignGrants } from "@/composables/features/useGrantedClassFeatures";
import { memberD20Extras, wornForm } from "@/composables/encounters/runnerD20";
import { useCarryBurden } from "@/composables/party/useCarryBurden";
import { useFlanking } from "@/composables/encounters/useFlanking";
import type { D20Extras } from "@/rules/d20";
import type { Sourced } from "@/systems/dnd5e/engine/effects.types";
import { applyDamage as applyDamageTo, rollDamageParts, type DamageAmount, type DamageApplied } from "@/rules/fight/resolution/damage";
import { applySaveOutcome as applySaveOutcomeTo, rollSaves, saveBonusFromBlock, settleSave, type SaveApplied, type SaveTargetResult } from "@/rules/fight/resolution/saves";
import { overrideAttack as overrideAttackWith, rollToHit, type AttackOutcome } from "@/rules/fight/resolution/attack";
import { creatureKindOf } from "@/rules/fight/spells/creatureKind";
import { rollConcentrationCheck, rollConditionSaveFor, type ConcentrationCheck, type ConditionSaveRoll } from "@/rules/fight/resolution/conditionSaves";
import { type ResolutionContext, type RollOptions } from "@/rules/fight/resolution/context";
import type { Companion } from "@/types/companion.types";
import type { RunCombatant } from "@/types/encounter.types";
import type { MonsterStatBlock } from "@/types/monster.types";
import type { DamagePart, Defenses, DefenseBypass, SaveAbility, StatBlockEntry } from "@/types/statBlock.types";

/**
 * The runner's action-resolution flow (#1017), with no UI in it.
 *
 * The steps themselves, and the pure rules under them, live in
 * `rules/fight/resolution/`, which the `encounter-command` function runs
 * too. This composable is the browser's half: it supplies the dice (through
 * `usePromptedRoll`, so the DM's physical-dice mode and the chat post are
 * honoured), the lookups (the party's live sheet AC, the monsters, NPCs and
 * companions the runner has loaded) and the fight (the encounter store). Every
 * step returns a plain object the UI can show and override before the next step
 * runs: a DM who rules differently from the numbers changes `hit`, `critical`
 * or `success` on the outcome, never the rules.
 */

export type { AttackOutcome } from "@/rules/fight/resolution/attack";
export type { ConcentrationCheck, ConditionSaveRoll } from "@/rules/fight/resolution/conditionSaves";
export type { DamageAmount, DamageApplied } from "@/rules/fight/resolution/damage";
export type { SaveApplied, SaveDamageShare, SaveTargetResult } from "@/rules/fight/resolution/saves";

export function useActionResolution(options: { companions?: MaybeRefOrGetter<Companion[]> } = {}) {
  const store = useEncounterRunStore();
  const { promptRoll } = usePromptedRoll();
  const { ruleset } = useTableRuleset();
  const { data: partyList } = useParty();
  const { acFor, wornGearFor, gearReady } = useArmorClass();
  const grants = useCampaignGrants();
  const { burdenOfGranted } = useCarryBurden();
  const { flanking } = useFlanking();

  /** What an action roll waits for: the features and the worn gear it is scored with. */
  async function rollReady(): Promise<void> {
    await grants.settled();
    await gearSettled(gearReady);
  }

  /**
   * The AC to roll against: the live combatant's (`attackedArmorClass`). A party member's is its sheet's AC worked out with that
   * combatant's own conditions, so a Shield of Faith or Mage Armor put on it in the fight is in it once; a printed AC takes the boons on top.
   */
  function armorClassFor(c: RunCombatant): number | null {
    const now = live(c);
    const m = now.type === "player" ? partyList.value?.find((p) => p.id === now.party_member_id) : undefined;
    return attackedArmorClass(now, m ? { ac: acFor(m, now.conditions), beastAc: m.wildshape_state?.beast_ac ?? null } : undefined);
  }

  function lookup(): DefenseLookup {
    return {
      monsters: store.availableMonsters,
      npcs: store.availableNpcs,
      companions: options.companions ? toValue(options.companions) : [],
      form: (id) => store.availableMonsters.find((m) => m.id === id)?.stat_block ?? null,
    };
  }

  /**
   * A combatant's typed defenses (#911 wave 6): its stat block's, plus what the rule engine finds on it (a character's species trait,
   * class feature, worn item, boon, a condition such as Rage). Reads what `creatureFor` reads, so a screen that calls it in a
   * computed updates when the features and gear arrive; a roll waits for them first (`rollReady`).
   */
  function defensesFor(c: RunCombatant): Defenses {
    return combatantDefenses(context(), c, lookup());
  }

  /** The same, with where each defense came from, for a line on a screen. */
  function defenseGrantsFor(c: RunCombatant): CreatureDefenses {
    return combatantDefensesWithSources(context(), c, lookup());
  }

  /** The stat block behind a combatant, or null for a party member or a missing source. */
  function statBlockFor(c: RunCombatant): MonsterStatBlock | null {
    const sources = lookup();
    if (c.monster_id) return sources.monsters.find((m) => m.id === c.monster_id)?.stat_block ?? null;
    if (c.npc_id) return sources.npcs.find((n) => n.id === c.npc_id)?.stat_block ?? null;
    if (c.companion_id) return sources.companions.find((x) => x.id === c.companion_id)?.stat_block ?? null;
    return c.stat_block ?? null;
  }

  /** A save bonus from the stat block, or null when the combatant has none (the player rolls their own). */
  function saveBonusFor(c: RunCombatant, ability: SaveAbility): number | null {
    return saveBonusFromBlock(statBlockFor(c), ability);
  }

  /**
   * What the rules know of a character besides its conditions (#911 wave 4): the features its classes grant. Only party members
   * have any (a combatant that is not one finds no member); nothing until the grants have loaded, which an action roll waits for (`rollReady`).
   */
  function creatureFor(c: RunCombatant): D20Extras {
    if (!grants.ready.value) return {};
    const m = partyList.value?.find((p) => p.id === c.party_member_id);
    // `nextRoll`: this is the roll the character makes now, so a DM's ruling for their next one counts, and the prompt claims it (#1437 t11).
    return m ? memberD20Extras(m, grants.grantedFor(m), wornForm(c, store.availableMonsters), { worn: wornGearFor(m.id), ready: gearReady.value, burden: burdenOfGranted(m, grants.grantedFor(m)) }, { nextRoll: true }) : {};
  }

  /** The live copy of a combatant: the store replaces objects on every change, so a held reference goes stale. */
  function live(c: RunCombatant): RunCombatant {
    return store.combatants.find((x) => x.instance_id === c.instance_id) ?? c;
  }

  /** The browser's side of the shared steps: a roll is the prompt's (a person's own dice in physical mode), a command is the store's. */
  function context(): ResolutionContext {
    return {
      ruleset: ruleset.value,
      dice: async (ask) => {
        // The roller's id is for a server holding a person's faces per creature; the prompt has no use for it.
        // `modes` are every source undecided: the prompt composes them once with the player's pick, so the decided `mode` is left out.
        // The lines that decided the mode and the DM's next-roll rulings go to the prompt as it takes them from a sheet's roll: it claims the rulings and keeps the lines of those it won.
        const { rollerId: _rollerId, mode, modes, reasons, oneShots, ...prompt } = ask;
        const result = await promptRoll({
          ...prompt,
          ...(modes === undefined ? (mode === undefined ? {} : { mode }) : { modes }),
          ...(reasons === undefined ? {} : { modeReasons: reasons }),
          ...(oneShots === undefined ? {} : { oneShots }),
        });
        return result ? { result, byPerson: result.manual === true } : null;
      },
      armorClassFor,
      defensesFor,
      saveBonusFor,
      creatureFor,
      // What damage limited to a kind of creature is judged by: the monster row behind it (a character is a humanoid).
      kindOf: (c) => creatureKindOf(c, { monsters: store.availableMonsters }),
      live,
      ...flanking,
      factionOf: (id) => store.combatants.find((x) => x.instance_id === id)?.faction_id ?? null,
      apply(command) {
        switch (command.type) {
          case "adjust_hp": {
            const outcome = store.adjustHp(command.instanceId, command.delta, { critical: command.critical });
            return outcome ? [{ type: "dying_outcome", instanceId: command.instanceId, outcome }] : [];
          }
          case "apply_condition":
            store.applyCondition(command.instanceId, command.condition);
            return [];
          case "remove_condition":
            store.removeCondition(command.instanceId, command.name);
            return [];
          case "set_conditions":
            store.setConditions(command.instanceId, command.conditions);
            return [];
          case "resolve_condition_save":
            store.resolveConditionSave(command.instanceId, command.name, command.success);
            return [];
          case "settle_ongoing_damage":
            store.settleOngoingDamage(command.instanceId, command.name);
            return [];
          case "end_concentration":
            store.endConcentration(command.instanceId, command.spell);
            return [];
          case "show_defense":
            store.showDefense(command.instanceId, command.damageType, command.defense);
            return [];
          case "show_deed":
            store.showDeed(command.instanceId, command.deed);
            return [];
        }
      },
    };
  }

  /**
   * Roll an attack at a target. Null when the DM cancels the roll prompt.
   * `delivery` only matters for a melee-or-ranged attack; it defaults to melee
   * within 5 feet and ranged beyond.
   */
  function resolveAttack(
    input: {
      attacker: RunCombatant;
      entry: StatBlockEntry;
      target: RunCombatant;
      dmMode?: RollMode;
      withinFiveFeet: boolean;
      /** From `rangedFactsFor`: a hostile beside the attacker, and long range. */
      hostileWithinFiveFeetOfAttacker?: boolean;
      longRange?: boolean;
      delivery?: "melee" | "ranged";
      /** The offers the DM ticked (`AttackOutcome.offers` before the roll), joined to the one composition. */
      accepted?: readonly Sourced[];
    } & RollOptions,
  ): Promise<AttackOutcome | null> {
    return rollReady().then(() => rollToHit(context(), input));
  }

  /**
   * Roll each damage part separately (so each keeps its type for resistance).
   * A critical doubles the dice, never the flat modifier. Null when the DM
   * cancels a roll prompt.
   */
  function rollDamage(
    input: { parts: DamagePart[]; critical: boolean; label: string; senderName?: string } & RollOptions,
  ): Promise<DamageAmount[] | null> {
    // The damage is applied through the target's defenses, which read its features and gear: wait for them as a roll does.
    return rollReady().then(() => rollDamageParts(context(), input));
  }

  /**
   * Run damage through the target's defenses and take it off its HP. A
   * concentrating target gets the Constitution save DC to offer, but only when
   * HP was actually lost (SRD: 0 damage forces no check).
   */
  function applyDamage(input: {
    target: RunCombatant;
    parts: DamageAmount[];
    defenses: Defenses;
    magical?: boolean;
    properties?: DefenseBypass[];
    critical?: boolean;
    attacker?: RunCombatant;
  }): DamageApplied {
    return applyDamageTo(context(), input);
  }

  /**
   * The Constitution save that keeps a spell going after damage. The bonus is
   * the stat block's; a combatant with none is refused here: the UI rolls those at the table.
   */
  function rollConcentration(input: { target: RunCombatant; damage: number } & RollOptions): Promise<ConcentrationCheck | null> {
    return rollReady().then(() => rollConcentrationCheck(context(), input));
  }

  /**
   * Roll the repeat save of a "save ends" condition (#1018). Null when the
   * combatant has no stat block (a party member: the player rolls at the table)
   * or the DM cancels the roll prompt; an automatic failure comes back failed
   * without a die.
   */
  function rollConditionSave(
    input: { target: RunCombatant; ability: SaveAbility; dc: number; label: string } & RollOptions,
  ): Promise<ConditionSaveRoll | null> {
    return rollReady().then(() => rollConditionSaveFor(context(), input));
  }

  /**
   * Roll the entry's saving throw for each target, one after another (physical
   * dice prompt once per roll). Targets with no stat block come back unrolled
   * with `bonus: null`; auto-fails come back failed without a die.
   */
  function resolveSaves(input: { entry: StatBlockEntry; targets: RunCombatant[] } & RollOptions): Promise<SaveTargetResult[]> {
    return rollReady().then(() => rollSaves(context(), input));
  }

  /**
   * Apply a save-based action. `damageParts` were rolled ONCE for all targets
   * (SRD "Saving Throws": one damage roll against everyone in the area); each
   * target takes all of it, half (rounded down) or none by its save, through
   * its own defenses. A failed target gains the save's conditions minus the
   * ones it is immune to. A target whose save is still unresolved is left
   * alone (`share: null`).
   */
  function applySaveOutcome(input: {
    attacker: RunCombatant;
    entry: StatBlockEntry;
    results: SaveTargetResult[];
    damageParts: DamageAmount[];
    magical?: boolean;
  }): SaveApplied[] {
    return applySaveOutcomeTo(context(), input);
  }

  /** The outcome after the DM overrides `hit` or `critical`, with the damage of the new hit worked out against what the fight knows of the target. */
  function overrideAttack(outcome: AttackOutcome, over: { hit?: boolean; critical?: boolean }): AttackOutcome {
    return overrideAttackWith(context(), outcome, over);
  }

  return {
    armorClassFor,
    defensesFor,
    defenseGrantsFor,
    saveBonusFor,
    creatureFor,
    resolveAttack,
    overrideAttack,
    rollDamage,
    applyDamage,
    rollConcentration,
    rollConditionSave,
    resolveSaves,
    settleSave,
    applySaveOutcome,
  };
}

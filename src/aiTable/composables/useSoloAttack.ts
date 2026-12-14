import { HIDDEN, isHidden } from "@/rules/fight/stances";
import { computed, ref, readonly } from "vue";
import { rangedFactsFor } from "@/composables/encounters/rangedFacts";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { PcAttackRow } from "@/types/pcAttack.types";
import { rollDie, type DieSize } from "@/lib/dice/dice";
import { NORMAL_ROLL, rollWithRules } from "@/lib/dice/diceRules";
import { dnd5eDiceRules } from "@/systems/dnd5e/dice/rules";
import { attackedArmorClass, withinFiveFeet, type DefenseLookup } from "@/rules/fight/targeting";
import { combatantDefenses } from "@/rules/fight/resolution/combatantDefenses";
import { attackLines, damageLine, type DamageMath } from "@/aiTable/lib/fight/pcAttack";
import { attackEntryOf, d20FromFaces, damageDicePlan, damageFromFaces, facesFit } from "@/rules/fight/pcAttacks/entry";
import type { BoardLine } from "@/aiTable/lib/fight/boardLines";
import { ActionRefused, type DiceAsk, type ResolutionContext } from "@/rules/fight/resolution/context";
import { applyDamage, rollDamageParts } from "@/rules/fight/resolution/damage";
import { rollToHit } from "@/rules/fight/resolution/attack";
import { choiceExtras } from "@/rules/items/weaponMagic";
import { creatureKindOf } from "@/rules/fight/spells/creatureKind";
import type { RollMode } from "@/systems/dnd5e/dice/rollMode";
import { attackRollMode, entryWeapon } from "@/rules/combat/attackRoll";
import { useFlanking } from "@/composables/encounters/useFlanking";
import type { D20Extras } from "@/rules/d20";
import type { WeaponDiceRules } from "@/rules/features/resolve";
import { applyDieRules } from "@/lib/dice/dieRules";
import type { RolledFaces } from "@/lib/dice/diceRules";
import { rollPromptArgs, type RollPromptArgs } from "@/rules/rollPrompt";
import { claimedExtras } from "@/aiTable/lib/tableRoll";
import { sourceKey } from "@/systems/dnd5e/engine/compose";
import type { RollOffer } from "@/lib/dice/diceRules";
import type { RunCombatant } from "@/types/encounter.types";
import type { DamagePart, StatBlockEntry } from "@/types/statBlock.types";
import type { RulesetKey } from "@/types/ruleset.types";

/**
 * One attack by the played character, step by step, with no UI of its own (the page draws each step).
 *
 * The rules are `rules/fight/resolution/` (`rollToHit` in attack.ts, `rollDamageParts` and `applyDamage` in damage.ts), the same ones the
 * server and the DM's runner use. What differs is where the dice come from: here they are the faces the player's
 * screen rolled or the player typed from real dice, never a prompt. The target's armour class and hit points are
 * read to decide the outcome and are never put in the state or in the lines that come back.
 */

export type SoloAttackState =
  | { step: "idle" }
  | { step: "aiming"; row: PcAttackRow }
  | { step: "to_hit"; row: PcAttackRow; targetId: string }
  | {
      step: "damage";
      row: PcAttackRow;
      targetId: string;
      critical: boolean;
      natural: number;
      total: number;
      /** What this hit deals: the attack's own damage and what the weapon's magic adds by itself to it (the dice the board asks for are these). */
      parts: DamagePart[];
      /** Extra damage the wielder decides on (a Flame Tongue's command word), offered as a tick before the dice. */
      choices: { label: string; part: DamagePart }[];
    }
  | { step: "resolving" };

export interface ToHitAnswer {
  /** One face, or two for advantage or disadvantage; a typed roll gives the one face kept. */
  faces: number[];
  atTable: boolean;
  /** What the player picked, and only that: the engine composes it with every other source once, as the card did to count the dice. */
  mode: RollMode;
  /** The ids of the offers the player ticked on the card (`toHitCard.offers`): they join the engine's one composition. */
  accepted?: readonly string[];
  /** The effect ids of the DM's next-roll rulings the card won the claim of (`RollPick.won`). A ruling not named here is not part of this roll; absent means none. */
  won?: readonly string[];
}

export type DamageAnswer = { faces: number[]; atTable: boolean } | { roll: true };

export interface SoloAttackOptions {
  /** The played character's instance id. */
  attackerId: () => string;
  /** The table's edition, for conditions and exhaustion. */
  ruleset: () => RulesetKey;
  /**
   * What the played character brings to a d20 beyond its conditions (features, level, proficiency bonus, scores); null
   * until they have loaded, when nothing can be rolled (`toHitCard` is null).
   */
  extras: () => D20Extras | null;
  /** What the features the played character holds do to the dice of this attack's damage (Great Weapon Fighting, `weaponDiceFor`); null for none. */
  weaponDice?: (row: PcAttackRow) => WeaponDiceRules | null;
}

export function useSoloAttack(options: SoloAttackOptions) {
  const store = useEncounterRunStore();
  const { flanking } = useFlanking();
  const state = ref<SoloAttackState>({ step: "idle" });

  function combatant(id: string): RunCombatant {
    const found = store.combatants.find((c) => c.instance_id === id);
    if (!found) throw new ActionRefused("That creature is not in the fight");
    return found;
  }

  /** The AC to roll against; a creature with none to read cannot be attacked this way, and the player is never asked for a roll first. */
  function armorClassFor(c: RunCombatant): number | null {
    // The live copy, boons included once (Shield of Faith on a foe): what the server's attack is rolled against as well.
    const ac = attackedArmorClass(store.combatants.find((x) => x.instance_id === c.instance_id) ?? c);
    if (ac === null) throw new ActionRefused(`${c.name} has no armour class to roll against`);
    return ac;
  }

  /**
   * What the rules ask of the outside world. Implemented: the dice (the supplied faces), the armour class, the
   * defenses (from the loaded stat block), the live combatant and the one command an attack gives (hit points).
   * Left to the rules' defaults: cover (`coverFor` is absent, so none), and the save bonus (an attack rolls no save).
   */
  function context(dice: (ask: DiceAsk) => ReturnType<ResolutionContext["dice"]>, won: readonly string[] = []): ResolutionContext {
    const lookup: DefenseLookup = {
      monsters: store.availableMonsters,
      npcs: store.availableNpcs,
      companions: [],
      form: (id) => store.availableMonsters.find((m) => m.id === id)?.stat_block ?? null,
    };
    const ctx: ResolutionContext = {
      ruleset: options.ruleset(),
      dice,
      armorClassFor,
      // The stat block's defenses and what the rules find on the creature, as the runner and the server answer them (#911 wave 6).
      defensesFor: (c) => combatantDefenses(ctx, c, lookup),
      saveBonusFor: () => null,
      // The played character's features join its d20 rolls; nobody else in a solo fight has any.
      creatureFor: (c) => (c.instance_id === options.attackerId() ? claimedExtras(options.extras() ?? {}, won) : {}),
      live: (c) => store.combatants.find((x) => x.instance_id === c.instance_id) ?? c,
      ...flanking,
      // What a hit's damage limited to a kind of creature ("an extra 3d6 against dragons") is judged by: the monster row behind the creature.
      kindOf: (c) => creatureKindOf(c, { monsters: store.availableMonsters }),
      factionOf: (id) => store.combatants.find((x) => x.instance_id === id)?.faction_id ?? null,
      apply(command) {
        if (command.type === "remove_condition") {
          store.removeCondition(command.instanceId, command.name);
          return [];
        }
        if (command.type === "show_defense") {
          store.showDefense(command.instanceId, command.damageType, command.defense);
          return [];
        }
        if (command.type === "show_deed") {
          store.showDeed(command.instanceId, command.deed);
          return [];
        }
        if (command.type !== "adjust_hp") throw new Error(`An attack never issues "${command.type}"`);
        const outcome = store.adjustHp(command.instanceId, command.delta, { critical: command.critical });
        return outcome ? [{ type: "dying_outcome", instanceId: command.instanceId, outcome }] : [];
      },
    };
    return ctx;
  }

  // What the attack under way is paid with: the Action on the character's own turn, the Reaction for an
  // opportunity attack on someone else's (PHB 2014 "Opportunity Attacks").
  let paying: "action" | "reaction" = "action";
  function spend(attackerId: string): void {
    if (paying === "reaction") store.setReactionUsed(attackerId, true);
    else store.setActionUsed(attackerId, true);
  }

  function aim(row: PcAttackRow) {
    paying = "action";
    state.value = { step: "aiming", row };
  }

  /** An opportunity attack: one melee attack at a creature that is leaving, paid with the Reaction. No aiming. */
  function strike(row: PcAttackRow, targetId: string) {
    combatant(targetId);
    paying = "reaction";
    state.value = { step: "to_hit", row, targetId };
  }

  function cancel() {
    state.value = { step: "idle" };
  }

  function pickTarget(instanceId: string) {
    if (state.value.step !== "aiming") return;
    const target = combatant(instanceId);
    if (target.instance_id === options.attackerId()) throw new ActionRefused("A character cannot attack themself");
    armorClassFor(target);
    state.value = { step: "to_hit", row: state.value.row, targetId: instanceId };
  }

  /** What a ranged attack adds to the roll, from where everyone stands now (PHB 2014 ch. 9 "Ranged Attacks"). */
  function rangedFor(attacker: RunCombatant, target: RunCombatant, entry: StatBlockEntry) {
    const attack = entry.structured.attack;
    if (!attack) throw new ActionRefused(`${entry.name} has no attack to roll`);
    return rangedFactsFor({
      attacker,
      target,
      combatants: store.combatants,
      factions: store.factions,
      attack,
      delivery: attack.delivery === "melee" ? "melee" : "ranged",
      occluders: store.occluders,
    });
  }

  /** The attack as the rules will take it: the same facts `rollToHit` is handed, worked out once, so the card and the engine decide from the same sources. */
  function attackFacts(row: PcAttackRow, targetId: string) {
    const entry = attackEntryOf(row);
    const attacker = store.combatants.find((c) => c.instance_id === options.attackerId());
    const target = store.combatants.find((c) => c.instance_id === targetId);
    const attack = entry?.structured.attack;
    if (!entry || !attack || !attacker || !target) return null;
    // Without a map the distance is unknown: a melee attack is taken as made from next to the foe, a ranged one as not.
    const near = withinFiveFeet(attacker, target) ?? row.kind === "melee";
    const ranged = rangedFor(attacker, target, entry);
    const delivery = attack.delivery === "melee_or_ranged" ? (near ? "melee" : "ranged") : attack.delivery;
    return { entry, attack, attacker, target, near, ranged, delivery };
  }

  /**
   * What the coming roll to hit already is, before the player's own pick: the bonus, every source of advantage or
   * disadvantage undecided (the map's ranged facts, the foe's conditions, the character's features), and why. The card
   * decides once with the pick; `rollToHit` gets only the pick, so the dice on screen are the dice the engine needs.
   * Null while the character's features have not loaded.
   */
  /** The engine's answer for the coming attack before the player's pick, and the attacker it was asked of. Null until the facts are there. */
  function attackAnswer(row: PcAttackRow, targetId: string) {
    const extras = options.extras();
    const facts = extras === null ? null : attackFacts(row, targetId);
    if (extras === null || facts === null) return null;
    const attacker = { ...extras, conditions: facts.attacker.conditions };
    // The Flanking rule, asked as `rollToHit` asks it: the ally the map shows, or the tick when no place is known.
    const flank = facts.delivery === "melee" && flanking.flankingFor !== undefined ? flanking.flankingFor(facts.attacker, facts.target) : undefined;
    const answer = attackRollMode({
      attacker,
      target: { conditions: facts.target.conditions },
      delivery: facts.delivery,
      // What the attack is made with and of what kind of weapon, as `rollToHit` reads them from the entry, so the card shows the number the engine rolls (Archery).
      ...(facts.attack.with === undefined ? {} : { with: facts.attack.with }),
      ...(entryWeapon(facts.entry) === undefined ? {} : { weapon: entryWeapon(facts.entry) }),
      withinFiveFeet: facts.near,
      hostileWithinFiveFeetOfAttacker: facts.ranged.hostileWithinFiveFeetOfAttacker,
      longRange: facts.ranged.longRange,
      ...(flank === undefined ? {} : { flanking: flank }),
      ruleset: options.ruleset(),
    });
    return { answer, attacker, bonus: facts.attack.bonus };
  }

  const toHitCard = computed<{ bonus: number; modes: RollMode[]; reasons: string[]; offers: RollOffer[]; oneShots: RollPromptArgs["oneShots"] } | null>(() => {
    const current = state.value;
    if (current.step !== "to_hit") return null;
    const asked = attackAnswer(current.row, current.targetId);
    if (!asked) return null;
    const args = rollPromptArgs(asked.answer, asked.attacker);
    return { bonus: asked.bonus + asked.answer.bonus, modes: args.modes, reasons: args.reasons, offers: args.offers, oneShots: args.oneShots };
  });

  /** The engine's own offers the player ticked, mapped back from the card's ids. A tick for an offer that is no longer there is dropped. */
  function acceptedOffers(row: PcAttackRow, targetId: string, ids: readonly string[] | undefined) {
    if (ids === undefined || ids.length === 0) return [];
    const asked = attackAnswer(row, targetId);
    return asked === null ? [] : asked.answer.offers.filter((o) => ids.includes(sourceKey(o)));
  }

  /** Roll to hit with the player's faces. A hit moves on to damage; a miss spends the Action and ends the attack. */
  async function rollToHitWith(answer: ToHitAnswer): Promise<BoardLine[]> {
    const before = state.value;
    if (before.step !== "to_hit") return [];
    const entry = attackEntryOf(before.row);
    if (!entry) throw new ActionRefused(`${before.row.name} has no attack to roll`);
    const attacker = combatant(options.attackerId());
    const target = combatant(before.targetId);
    state.value = { step: "resolving" };
    try {
      // The player's faces answer the d20 only. Any other die this roll asks for (a boon's d4: PHB "Bless") is the app's to
      // roll, since the player was asked for a d20 and nothing else.
      const ctx = context(async (ask) =>
        ask.counts[20] === undefined
          ? { result: rollWithRules(dnd5eDiceRules, ask.counts, ask.modifier, NORMAL_ROLL, rollDie), byPerson: false }
          : { result: d20FromFaces(answer.faces, ask.mode ?? "normal", ask.modifier, ask.label), byPerson: answer.atTable }, answer.won ?? []);
      const near = withinFiveFeet(attacker, target) ?? before.row.kind === "melee";
      const outcome = await rollToHit(ctx, { attacker, entry, target, withinFiveFeet: near, ...rangedFor(attacker, target, entry), dmMode: answer.mode, accepted: acceptedOffers(before.row, before.targetId, answer.accepted), silent: true });
      if (!outcome) throw new Error("The roll to hit came back empty");
      // PHB 2014 "Unseen Attackers and Targets": an attack gives the hider's place away, whether it hits or misses.
      // The roll above was made while still hidden, so it had the advantage.
      if (isHidden(attacker.conditions)) store.removeCondition(attacker.instance_id, HIDDEN);
      const hit = outcome.hit === true;
      const lines = attackLines({
        attackerName: attacker.name,
        targetName: target.name,
        weapon: before.row.name,
        natural: outcome.natural,
        bonus: outcome.total - outcome.natural,
        hit,
        critical: outcome.critical,
        damage: null,
        atTable: answer.atTable,
      });
      if (hit) {
        const weapon = entry.structured.attack?.weapon;
        const own = entry.structured.attack?.hit[0];
        const choices = weapon === undefined ? [] : choiceExtras(weapon.extra, { targetKind: ctx.kindOf === undefined ? null : ctx.kindOf(target), natural: outcome.natural }, own === undefined ? null : own.type);
        if (outcome.damageParts === null) throw new Error("A hit came back with no damage to roll");
        state.value = { step: "damage", row: before.row, targetId: before.targetId, critical: outcome.critical, natural: outcome.natural, total: outcome.total, parts: outcome.damageParts, choices };
      } else {
        spend(attacker.instance_id);
        state.value = { step: "idle" };
      }
      return lines;
    } catch (error) {
      state.value = before;
      throw error;
    }
  }

  /**
   * Roll the damage of a hit (a critical rolls the dice twice over, never the modifier), take it off the target
   * through its defenses, and spend the Action. Typed faces must be one per die, in `damageDicePlan` order, of the parts the hit
   * deals and the `chosen` extras the player ticked (`choices` of the damage step).
   */
  async function rollDamageWith(answer: DamageAnswer, chosen: readonly DamagePart[] = []): Promise<BoardLine[]> {
    const before = state.value;
    if (before.step !== "damage") return [];
    const entry = attackEntryOf(before.row);
    if (!entry || !entry.structured.attack) throw new ActionRefused(`${before.row.name} has no damage to roll`);
    const parts = [...before.parts, ...chosen];
    const attacker = combatant(options.attackerId());
    const target = combatant(before.targetId);
    const plan: DieSize[] = damageDicePlan(parts, before.critical);
    const supplied = "faces" in answer ? answer.faces : null;
    if (supplied !== null && !facesFit(supplied, plan)) throw new ActionRefused("Those dice do not match the damage to roll");
    let used = 0;
    // The dice as they fell and what was added, for the line the player reads.
    const math: DamageMath = { dice: [], modifier: 0, atTable: supplied !== null };
    const faceFor = (sides: DieSize): number => {
      const face = supplied === null ? rollDie(sides) : supplied[used];
      used += 1;
      return face;
    };
    state.value = { step: "resolving" };
    try {
      const ctx = context(async (ask) => {
        const thrown: RolledFaces = {};
        for (const [size, count] of Object.entries(ask.counts)) {
          const sides = Number(size) as DieSize;
          thrown[sides] = Array.from({ length: count ?? 0 }, () => faceFor(sides));
        }
        // Dice rolled here are rerolled here. Dice thrown at the table are what stands after the player rerolled them by hand (the board
        // says which), so only a floor is laid over those.
        const ruled = applyDieRules(thrown, ask.dieRules ?? [], supplied === null ? rollDie : null);
        for (const [size, faces] of Object.entries(ruled.faces)) for (const face of faces ?? []) math.dice.push({ sides: Number(size) as DieSize, face });
        math.modifier += ask.modifier;
        return { result: damageFromFaces(Object.values(ruled.faces).flatMap((faces) => faces ?? []), ask.modifier, ask.label), byPerson: supplied !== null };
      });
      const amounts = await rollDamageParts(ctx, { parts, critical: before.critical, label: `${before.row.name} damage`, senderName: attacker.name, silent: true, diceRules: options.weaponDice === undefined ? null : options.weaponDice(before.row) });
      if (!amounts) throw new Error("The damage roll came back empty");
      const applied = applyDamage(ctx, { target, parts: amounts, defenses: ctx.defensesFor(target), magical: entry.structured.attack.weapon?.magical, critical: before.critical, attacker });
      spend(attacker.instance_id);
      state.value = { step: "idle" };
      return [damageLine(attacker.name, applied.parts, math)];
    } catch (error) {
      state.value = before;
      throw error;
    }
  }

  /** What the character's features do to the dice of the hit waiting for its damage (Great Weapon Fighting); null for none, or no hit waiting. */
  const damageDiceRules = computed<WeaponDiceRules | null>(() => {
    const s = state.value;
    return s.step === "damage" && options.weaponDice !== undefined ? options.weaponDice(s.row) : null;
  });

  return { state: readonly(state), damageDiceRules, toHitCard, aim, strike, cancel, pickTarget, rollToHit: rollToHitWith, rollDamage: rollDamageWith };
}

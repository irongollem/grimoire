import type { RollMode } from "../../systems/dnd5e/dice/rollMode.ts";
import type { D20Roll, Sourced } from "../../systems/dnd5e/engine/effects.types.ts";
import { askD20, resolveAutoCrit, type D20Answer } from "../../systems/dnd5e/engine/resolve.ts";
import { pickedModes, situational } from "../../systems/dnd5e/engine/situation.ts";
import { d20Subject, flooredDie, type D20Creature } from "../d20.ts";
import { hasCondition, isIncapacitated } from "../conditions.ts";
import { isDodging } from "../fight/stances.ts";
import { speedIsZero } from "../fight/terrain/movementBudget.ts";
import type { RulesetKey } from "../../types/ruleset.types.ts";

export interface AttackRollModeInput {
  /** Who attacks: its conditions, and the features that give it advantage or a bonus where the caller knows them. */
  attacker: D20Creature;
  /** Who is attacked: its conditions are advantage or disadvantage to the attacker (the `against` effects). */
  target: D20Creature;
  /** Unstated, an effect that waits on it is offered (`offers`) rather than applied. */
  delivery?: "melee" | "ranged";
  /** What the attack is made with, when the structure says it. Unstated, an effect that waits on it is offered. */
  with?: "weapon" | "spell" | "unarmed";
  /** What the weapon is, when the attack is made with one and the caller knows it (a thrown dagger: melee). Unstated, an effect that waits on it (Archery) is offered. */
  weapon?: "melee" | "ranged";
  /**
   * The attacker is within 5 feet of the TARGET (vs. Prone: advantage there, disadvantage beyond; the caller decides).
   * It is not the ranged close-combat fact, which is about a hostile next to the ATTACKER (`hostileWithinFiveFeetOfAttacker`).
   * Unstated, Prone's advantage and disadvantage are offered rather than applied.
   */
  withinFiveFeet?: boolean;
  /**
   * A hostile creature that is not incapacitated stands within 5 feet of the ATTACKER, whoever it is, not only the
   * target. Ranged attacks only. Omitted means not known to be so. Worked out by `closeCombatThreat` in terrain/sight.ts.
   */
  hostileWithinFiveFeetOfAttacker?: boolean;
  /**
   * Flanking (the optional rule, DMG 2014 ch. 8), for a melee attack: `{ ally }` names the ally the map shows opposite the attacker
   * (`flankingAlly`), which gives advantage with the reason "Flanking: <ally>"; "unknown" is a table with no positions to read, where
   * it is offered to the person to tick instead. Absent: the rule is off, and nothing changes.
   */
  flanking?: { ally: string } | "unknown";
  /** The target is beyond the weapon's or spell's normal range (the "long range" band). Ranged attacks only. */
  longRange?: boolean;
  ruleset: RulesetKey;
  /** The DM's own override, composed like any other source. */
  dmMode?: RollMode;
  /** The player's own pick (the long-press picker), composed like any other source. */
  playerMode?: RollMode;
  /** Offers the person accepted from an earlier answer (`withOffers`). */
  accepted?: readonly Sourced[];
}

/** Flanking as an effect of one roll: advantage on a melee attack. Its id is the rule's, so the person's tick and the map's answer are one source and count once. */
function flankingEffect(label: string): Sourced {
  return situational("flanking", label, "advantage", { roll: "attack", delivery: "melee" }, "optional_rule");
}

/** The roll an attack is, as the engine's filters read it. */
function attackTest(input: Pick<AttackRollModeInput, "delivery" | "with" | "weapon" | "withinFiveFeet">): D20Roll {
  return {
    roll: "attack",
    ...(input.delivery === undefined ? {} : { delivery: input.delivery }),
    ...(input.with === undefined ? {} : { with: input.with }),
    ...(input.weapon === undefined ? {} : { weapon: input.weapon }),
    ...(input.withinFiveFeet === undefined ? {} : { within_five_feet: input.withinFiveFeet }),
  };
}

/** What kind of weapon an attack entry is made with, where its builder knew (`AttackStructure.weapon.ranged`): a thrown dagger is a melee weapon, a dart a ranged one. Unstated, an effect that waits on it (Archery) is offered. */
export function entryWeapon(entry: { structured: { attack?: { weapon?: { ranged?: boolean } } } }): "melee" | "ranged" | undefined {
  const ranged = entry.structured.attack?.weapon?.ranged;
  return ranged === undefined ? undefined : ranged ? "ranged" : "melee";
}

/** What an attack entry is made with: its structure says so when its builder knew (`AttackStructure.with`), else its printed line does (`attackWith`). */
export function entryWith(entry: { description: string; structured: { attack?: { with?: "weapon" | "spell" | "unarmed" } } }): "weapon" | "spell" | "unarmed" | undefined {
  const made = entry.structured.attack?.with;
  return made === undefined ? attackWith(entry) : made;
}

/**
 * What an attack entry is made with, where the entry says it in prose (`entryWith` reads the structure first): the printed attack line of a 2014 stat block reads "Melee Weapon
 * Attack:" or "Ranged Spell Attack:". No structure field says it (`AttackStructure` has a delivery, a bonus and the hit), so
 * the prose is the only source; an entry whose text does not say it (a 2024 block's "Melee Attack Roll:", a structured entry
 * with no prose) is left unstated and an effect that waits on it is offered, never guessed. A caller that knows it (a cast
 * spell) states it itself.
 */
export function attackWith(entry: { description: string }): "weapon" | "spell" | undefined {
  const printed = /\b(?:melee|ranged)(?: or (?:melee|ranged))? (weapon|spell) attack\b/i.exec(entry.description);
  return printed === null ? undefined : printed[1].toLowerCase() === "spell" ? "spell" : "weapon";
}

/**
 * Advantage or disadvantage on an attack roll, the bonus it adds, and the reason for each (`reasons`, in words through
 * `reasonLabels`). RAW, any number of advantage sources and any number of disadvantage sources cancel to a straight roll:
 * the count of sources never matters. Every source (the attacker's conditions and features, the target's conditions,
 * Dodging, a ranged attack in close combat, long range, the DM's mode, the player's pick) is one effect to the engine,
 * which composes them once.
 */
export function attackRollMode(input: AttackRollModeInput): D20Answer {
  const { attacker, target, ruleset } = input;
  const situation: Sourced[] = [];

  // Dodge (PHB 2014 "Dodge", SRD 5.2 "Dodge [Action]"): disadvantage on attacks against the dodger, but only while it
  // can see the attacker and is able to act, and is lost when its Speed drops to 0 (PHB 2014 "Dodge"; SRD 5.2 "Dodge
  // [Action]"). A Blinded dodger sees nothing and an Invisible attacker is not seen. Not an effect of a condition on the
  // bearer (it reads the attacker too), so it is worked out here and handed in as a fact of the roll.
  if (
    isDodging(target.conditions) &&
    !isIncapacitated(target.conditions) &&
    !speedIsZero(target.conditions, ruleset) &&
    !hasCondition(target.conditions, "Blinded") &&
    !hasCondition(attacker.conditions, "Invisible")
  ) {
    situation.push(situational("dodging", "target is Dodging", "disadvantage", { roll: "attack" }));
  }
  // PHB 2014 ch. 9 "Ranged Attacks in Close Combat"; SRD 5.2 "Ranged Attacks": disadvantage when a hostile creature
  // that can see you and is not Incapacitated is within 5 feet of the ATTACKER. Not the target-distance fact above.
  if (input.delivery === "ranged" && input.hostileWithinFiveFeetOfAttacker === true) {
    situation.push(situational("close-combat", "Ranged attack with an enemy within 5 ft", "disadvantage", { roll: "attack", delivery: "ranged" }));
  }
  // PHB 2014 ch. 9 "Long Range"; SRD 5.2 "Long Range": disadvantage beyond the normal range.
  if (input.delivery === "ranged" && input.longRange === true) {
    situation.push(situational("long-range", "Long range", "disadvantage", { roll: "attack", delivery: "ranged" }));
  }
  situation.push(...pickedModes({ dm: input.dmMode, player: input.playerMode }));
  // DMG 2014 ch. 8 "Flanking": advantage on a melee attack roll. Worked out by the map where it has positions, else offered.
  // The effect's own filter is the melee one, so a ranged attack is neither helped nor offered it.
  const { flanking } = input;
  if (flanking !== undefined && flanking !== "unknown") situation.push(flankingEffect(`Flanking: ${flanking.ally}`));

  return askD20(d20Subject(attacker), {
    ruleset,
    test: attackTest(input),
    target: d20Subject(target),
    situation,
    ...(flanking === "unknown" ? { offerable: [flankingEffect("Flanking")] } : {}),
    ...(input.accepted === undefined ? {} : { accepted: input.accepted }),
  });
}

/**
 * Whether a hit on `target` is automatically a critical hit (SRD conditions: Paralyzed and Unconscious, from within 5 ft):
 * the target's `against` effects, asked of the engine.
 */
export function autoCritOnHit(target: D20Creature, withinFiveFeet: boolean, ruleset: RulesetKey): boolean {
  return resolveAutoCrit(d20Subject({ conditions: [] }), {
    ruleset,
    target: d20Subject(target),
    test: { roll: "attack", within_five_feet: withinFiveFeet },
  }).value;
}

export interface AttackResolution {
  natural: number;
  total: number;
  hit: boolean;
  critical: boolean;
  fumble: boolean;
}

/**
 * Compare an attack roll to AC. `d20` is the kept die after advantage/disadvantage.
 * A natural 20 always hits and a natural 1 always misses whatever the numbers say
 * (SRD "Rolling 1 or 20"), read on the die as it fell. `critOn` (Improved Critical: 19) is the lowest die that makes a HIT critical:
 * it does not make a 19 hit. `d20Bonus` is what the d20 answer adds beyond the attack bonus (the
 * 2024 Exhaustion penalty, <= 0, or a feature's bonus); `floor` raises the die the TOTAL uses (a floor on the natural roll,
 * "treat a roll below 10 as 10"), never the natural 1 and 20.
 */
export function resolveAttack(input: {
  d20: number;
  bonus: number;
  targetAc: number;
  d20Bonus?: number;
  floor?: number | null;
  autoCrit?: boolean;
  critOn?: number;
}): AttackResolution {
  const { d20, bonus, targetAc, autoCrit = false, critOn = 20 } = input;
  const total = flooredDie(d20, input.floor) + bonus + (input.d20Bonus ?? 0);
  const fumble = d20 === 1;
  const hit = !fumble && (d20 === 20 || total >= targetAc);
  return { natural: d20, total, hit, critical: hit && (d20 >= critOn || autoCrit), fumble };
}

import type { PromptedRollArgs } from "@/composables/dice/usePromptedRoll";
import { savingThrowEntries, type SaveEntry } from "@/rules/characterChecks";
import { checkAnswer, jackOfAllTrades, type CheckAnswer } from "@/rules/skillCheck";
import { activeToggles } from "@/rules/features/characterFeatures";
import { attackRollMode } from "@/rules/combat/attackRoll";
import { saveRollMode } from "@/rules/combat/savingThrow";
import { characterInitiativeSource, initiativeRoll } from "@/rules/initiative";
import { ruleExtrasOf } from "@/rules/ruleEffects";
import { withFightEffects } from "@/rules/fight/fightEffects";
import { rollPromptArgs } from "@/rules/rollPrompt";
import { d20Subject, type D20Creature } from "@/rules/d20";
import type { RollMode } from "@/systems/dnd5e/dice/rollMode";
import type { AbilityKey, Sourced } from "@/systems/dnd5e/engine/effects.types";
import { reasonLines } from "@/systems/dnd5e/engine/reasons";
import { situational } from "@/systems/dnd5e/engine/situation";
import { askD20, resolveCritRange, type D20Answer } from "@/systems/dnd5e/engine/resolve";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";
import type { AbilityScores } from "@/types/multiclass.types";
import type { FightEffectOnCombatant } from "@/types/encounter.types";
import type { D20Gear } from "@/composables/party/d20Gear";
import type { PartyMember, SkillKey, SkillProfLevel } from "@/types/party.types";
import type { RulesetKey } from "@/types/ruleset.types";
import type { SaveAbility } from "@/types/statBlock.types";

/** What a d20 roll hands to `promptRoll`, besides its counts, label and the rest: everything the answer decided, undecided. */
export type RollArgs = Pick<PromptedRollArgs, "modifier" | "modes" | "oneShots" | "reasons" | "modeReasons" | "ownRoll" | "offers" | "bonusDice" | "floor">;

/**
 * Every d20 a character rolls, answered by the one rule engine (#911 wave 4). Built once per character by
 * `useCharacterD20`, then handed to the sheet's tabs as one `rolls` prop, so no component derives a disadvantage flag
 * or an Exhaustion penalty of its own. An answer is for display (the badge on a button) and, after `settled()`, for
 * rolling: it reads the features granted so far, so a roll that skipped `settled()` could be scored on half-loaded ones.
 */
export interface CharacterRolls {
  /** The creature the engine judges these rolls by: the character's conditions, features, level and effective scores. */
  creature(): D20Creature;
  /** The scores in effect these rolls are made with (`CharacterRollsSource.scores`): the modifier a save or check adds is read from them. */
  scores(): AbilityScores;
  /** An ability check, or a skill check when `skill` is given. `modifier` is everything added to the die. */
  check(ability: AbilityKey, skill?: SkillKey): CheckAnswer;
  /**
   * A check that is neither a skill nor a plain ability check: a tool's (a craft). `ability` unstated is offered, not applied. `proficient` says whether the
   * character adds its proficiency bonus, so Jack of All Trades is left out when it does. The caller scores its own base.
   */
  toolCheck(ability: AbilityKey | undefined, proficient: boolean): D20Answer;
  /** The save before any effect: ability modifier and proficiency, a Wild Shape form's in them. What a roll is handed. */
  saveEntry(ability: SaveAbility): SaveEntry | undefined;
  /** How proficient the character is in a skill, a Wild Shape form's proficiencies included. */
  skillLevel(skill: SkillKey): SkillProfLevel;
  /** A saving throw. `against` is stated only when known: unstated, an effect that waits on it is offered. */
  save(ability: SaveAbility, opts?: { against?: readonly string[]; kind?: "save" | "concentration" | "death_save" }): D20Answer;
  /**
   * An attack roll. The target is unknown from a player's sheet, so what depends on it is offered, and what the
   * attack is made with stays unstated unless given.
   */
  attack(opts?: {
    delivery?: "melee" | "ranged";
    with?: "weapon" | "spell" | "unarmed";
    /** What the weapon is (a thrown dagger is a melee weapon thrown at range), where it is known. */
    weapon?: "melee" | "ranged";
    /** Facts of this roll the character's own rows do not carry (Innate Sorcery's advantage on a spell attack), composed with the rest. */
    situation?: readonly Sourced[];
  }): D20Answer;
  /**
   * The lowest d20 face that is a critical hit for an attack made as `facts` says (a Champion's 19, a keen blade's own range:
   * `weaponCritFrom`). The character's features limited to some kind of attack count only when the attack is stated to be it,
   * so a custom attack that may be a spell gets no weapon range unless `with` is given.
   */
  critFrom(facts: { with?: "weapon" | "spell" | "unarmed" }, weaponCritFrom?: number): number;
  /** The initiative roll: `modifier` is the whole number added. */
  initiative(): D20Answer & { modifier: number };
  /** Resolves once the features that decide these answers have loaded. A roll awaits it first. */
  settled(): Promise<void>;
  /**
   * The arguments a roll spreads into `promptRoll`: `base` (the number the sheet adds before any effect) plus the
   * answer's bonus, and every mode undecided so the player's picks and the source cancel once, in the dice rules.
   * `override` is the explicit long-press pick.
   */
  args(answer: D20Answer, base: number, override?: RollMode | null): RollArgs;
}

export interface CharacterRollsSource {
  member: () => PartyMember | null | undefined;
  /** The features the character's classes, species and background grant; empty until they load. */
  features: () => readonly EngineFeature[];
  /** The character's level, when known. */
  level: () => number | undefined;
  /** The scores in effect: a Wild Shape form's STR, DEX and CON replace the character's own. */
  scores: () => AbilityScores;
  /** The table's edition: conditions and Exhaustion follow it. */
  ruleset: () => RulesetKey;
  /**
   * What the character's worn gear does and what it wears (`d20GearOf`): a Ring of Protection's bonus on a save, noisy armour's
   * Stealth disadvantage. Handed to every d20 exactly once, so the number a sheet shows is the number it rolls. Absent where the
   * caller knows no gear.
   */
  gear?: () => D20Gear;
  /**
   * What the fight's applied events do to this character now (`useFightEffectsStore().forMember`, #911 wave 7): their rules join its
   * own and the conditions they impose count among its conditions, for every roll. Never on the sheet, so this is the one place a
   * player's own phone learns of them. Absent where no fight is read (a sheet outside one).
   */
  fightEffects?: () => readonly FightEffectOnCombatant[];
  /**
   * The Flanking rule for an attack made from the sheet (DMG 2014 ch. 8): "unknown" while the table plays with it and the character is in a
   * live fight, so a melee attack offers the advantage to tick (the sheet knows no target and no places). Absent: the rule is off or no
   * fight is on, and an attack is as it always was.
   */
  flanking?: () => "unknown" | undefined;
  /** Whether the fight this character still owes an initiative roll has marked it surprised (2024: disadvantage on that roll). */
  surprised?: () => boolean;
  settled: () => Promise<void>;
}

/** The pure core of `useCharacterD20`: getters in, answers out. Component tests build it without any query. */
export function characterRolls(src: CharacterRollsSource): CharacterRolls {
  /** What the fight's events do to the character, in the shape `withFightEffects` reads. */
  const fromFight = () => ({ fight_effects: src.fightEffects === undefined ? [] : [...src.fightEffects()] });
  function creature(): D20Creature {
    const member = src.member();
    return withFightEffects(
      {
        conditions: member ? member.conditions : [],
        features: src.features(),
        level: src.level(),
        proficiencyBonus: member ? member.proficiency_bonus : 0,
        toggles: member ? [...activeToggles(member.class_choices)] : [],
        abilityScores: src.scores(),
        ...(src.gear === undefined ? {} : src.gear()),
        ...ruleExtrasOf(member?.rule_effects, { nextRoll: true }),
      },
      fromFight(),
    );
  }
  const jack = () => jackOfAllTrades(src.features(), src.ruleset());

  return {
    creature,
    scores: () => src.scores(),
    saveEntry: (ability) => savingThrowEntries(src.member(), src.scores())?.[ability],
    skillLevel: (skill) => src.member()?.skill_proficiencies?.[skill] ?? "none",
    check(ability, skill) {
      const member = src.member();
      // A character that is not loaded has nothing to score a check by: a flat sheet, which no roll is made from.
      const source = member ?? { ...src.scores(), proficiency_bonus: 0 };
      const own = ruleExtrasOf(member?.rule_effects, { nextRoll: true });
      const held = withFightEffects({ conditions: member ? member.conditions : [], ...own }, fromFight());
      return checkAnswer({
        source,
        jack: jack(),
        ability,
        ...(skill === undefined ? {} : { skill }),
        overrideScores: src.scores(),
        conditions: member ? member.conditions : [],
        level: src.level(),
        gear: { ...(src.gear === undefined ? {} : src.gear()), ...(held.rules === undefined ? {} : { rules: held.rules }), ...(own.trackers === undefined ? {} : { trackers: own.trackers }) },
      });
    },
    toolCheck(ability, proficient) {
      return askD20(d20Subject(creature()), { ruleset: src.ruleset(), test: { roll: "check", ...(ability === undefined ? {} : { ability }), proficient } });
    },
    save(ability, opts = {}) {
      return saveRollMode({
        creature: creature(),
        ability,
        ruleset: src.ruleset(),
        ...(opts.against === undefined ? {} : { against: opts.against }),
        ...(opts.kind === undefined ? {} : { kind: opts.kind }),
      });
    },
    attack(opts = {}) {
      if (opts.situation !== undefined) {
        return askD20(d20Subject(creature()), {
          ruleset: src.ruleset(),
          test: {
            roll: "attack",
            ...(opts.delivery === undefined ? {} : { delivery: opts.delivery }),
            ...(opts.with === undefined ? {} : { with: opts.with }),
            ...(opts.weapon === undefined ? {} : { weapon: opts.weapon }),
          },
          situation: opts.situation,
        });
      }
      return attackRollMode({
        attacker: creature(),
        target: { conditions: [] },
        ruleset: src.ruleset(),
        ...(src.flanking === undefined || src.flanking() === undefined ? {} : { flanking: "unknown" as const }),
        ...(opts.delivery === undefined ? {} : { delivery: opts.delivery }),
        ...(opts.with === undefined ? {} : { with: opts.with }),
        ...(opts.weapon === undefined ? {} : { weapon: opts.weapon }),
      });
    },
    critFrom(facts, weaponCritFrom = 20) {
      const own = resolveCritRange(d20Subject(creature()), { ruleset: src.ruleset(), ...(facts.with === undefined ? {} : { attackWith: facts.with }) }).value;
      return Math.min(own, weaponCritFrom);
    },
    initiative() {
      const member = src.member();
      if (!member) throw new Error("Initiative asked for a character that is not loaded");
      return initiativeRoll(withFightEffects({ ...characterInitiativeSource(member, jack(), src.scores()), conditions: member.conditions, ...(src.gear === undefined ? {} : src.gear()), ...ruleExtrasOf(member.rule_effects, { nextRoll: true }), ...(src.surprised?.() ? { surprised: true } : {}) }, fromFight()), src.ruleset());
    },
    settled: () => src.settled(),
    args(answer, base, override = null) {
      const prompt = rollPromptArgs(answer, creature());
      return {
        modifier: base + answer.bonus,
        ...prompt,
        // The character's own roll: it takes the player's pick (the runner, rolling the same engine answer for the DM, does not).
        ownRoll: true,
        modes: override === null ? prompt.modes : [...prompt.modes, override],
        modeReasons: override === null ? prompt.modeReasons : [...prompt.modeReasons, pickLine(override)],
      };
    },
  };
}

/** What a roll button shows of its answer: "Adv" or "Dis" when the die is not straight, and why, as the DM reads it. */
export function rollHint(answer: D20Answer): { badge: "Adv" | "Dis" | null; title: string | undefined } {
  const why = reasonLines(answer.reasons).join(", ");
  return {
    badge: answer.mode === "advantage" ? "Adv" : answer.mode === "disadvantage" ? "Dis" : null,
    title: why === "" ? undefined : why,
  };
}

/**
 * A spell attack's roll arguments: the caster's own answer for a spell attack, with Innate Sorcery's advantage (when active for
 * this spell) as a fact of the roll beside the character's rows and the player's pick.
 */
export function spellAttackArgs(rolls: CharacterRolls, bonus: number, override: RollMode | null, innateAdvantage: boolean): RollArgs {
  return rolls.args(
    rolls.attack({
      with: "spell",
      ...(innateAdvantage ? { situation: [situational("innate-sorcery", "Innate Sorcery", "advantage", { roll: "attack", with: "spell" })] } : {}),
    }),
    bonus,
    override,
  );
}

/** What an attack is, as the engine's filters read it. Unstated parts are offered, not applied. */
export type AttackFacts = { delivery?: "melee" | "ranged"; with?: "weapon" | "spell" | "unarmed"; weapon?: "melee" | "ranged" };
export const UNARMED_ATTACK: AttackFacts = { delivery: "melee", with: "unarmed" };
/** An improvised weapon is a melee weapon attack. */
export const IMPROVISED_ATTACK: AttackFacts = { delivery: "melee", with: "weapon" };
/** A throw is delivered at range; whether the weapon is a melee one (a dagger, a javelin) or a ranged one (a dart) is `weaponThrown`'s. */
export const THROWN_ATTACK: AttackFacts = { delivery: "ranged", with: "weapon" };
/** A thrown weapon's attack: delivered at range, and a melee weapon or a ranged one as the weapon is (PHB: Archery is for "ranged weapons", which a thrown dagger is not). */
export function weaponThrown(weaponIsRanged: boolean): AttackFacts {
  return { ...THROWN_ATTACK, weapon: weaponIsRanged ? "ranged" : "melee" };
}
/** A weapon attack: ranged for a ranged weapon, else melee; a custom weapon with no vault row is an improvised melee one. */
export function weaponAttackFacts(ranged: boolean): AttackFacts {
  return { delivery: ranged ? "ranged" : "melee", with: "weapon", weapon: ranged ? "ranged" : "melee" };
}

/** The line a roll option the player picked by hand gives the card. */
const pickLine = (mode: RollMode): string => `${mode === "advantage" ? "Advantage" : "Disadvantage"}: the player's choice`;

/** A spell attack's arguments for a caster the party list does not hold: no conditions or features to judge, so only Innate Sorcery and the player's pick are modes. It is still a character's own roll, so it takes the pick. */
export function spellAttackArgsWithoutCaster(bonus: number, override: RollMode | null, innateAdvantage: boolean): Pick<RollArgs, "modifier" | "modes" | "modeReasons" | "ownRoll"> {
  return {
    modifier: bonus,
    modes: [...(innateAdvantage ? (["advantage"] as const) : []), ...(override === null ? [] : [override])],
    modeReasons: [...(innateAdvantage ? ["Advantage: Innate Sorcery"] : []), ...(override === null ? [] : [pickLine(override)])],
    ownRoll: true,
  };
}

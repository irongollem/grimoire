import { abilityMod } from "./abilityScore.ts";
import type { JackOfAllTrades } from "./skillCheck.ts";
import { d20Subject, type D20Creature } from "./d20.ts";
import { activeToggles } from "./features/characterFeatures.ts";
import type { RollMode } from "../systems/dnd5e/dice/rollMode.ts";
import type { AbilityKey, Sourced } from "../systems/dnd5e/engine/effects.types.ts";
import type { EngineFeature } from "../systems/dnd5e/engine/subject.types.ts";
import { askD20, type D20Answer } from "../systems/dnd5e/engine/resolve.ts";
import { pickedModes, situational } from "../systems/dnd5e/engine/situation.ts";
import type { RulesetKey } from "../types/ruleset.types.ts";
import type { AppliedCondition } from "../types/condition.types.ts";
import type { WildshapeState } from "../types/encounter.types.ts";
import type { PartyMember } from "../types/party.types.ts";

/**
 * The one initiative rule (#1149). Every place that rolls or shows initiative
 * reads it: the player sheet, Hearth, the player's encounter panel, the DM's
 * runner (each roll button, Roll all, the Start roll), the Random Initiative
 * Each Round re-roll and the turn-order tie-break. A character on their sheet
 * and a combatant in a fight are both an `InitiativeSource`, so the same
 * character rolls the same number whoever presses the button.
 *
 * Initiative is a Dexterity check (PHB 2014 and SRD 5.2 "Initiative"), so it
 * takes what a check takes: the DEX modifier (a Wild Shape form's DEX replaces
 * the character's, in both editions), what the character adds to it (Alert and
 * similar, `party_members.initiative_bonus`, and a 2014 Bard's Jack of All
 * Trades), and the check's conditions.
 */
export interface InitiativeSource {
  /** The creature's own DEX modifier. */
  dex_mod: number;
  /**
   * A 2024 stat block's printed initiative (monsters and NPCs only). It is the
   * whole modifier, so it replaces DEX and everything else.
   */
  initiative_bonus?: number | null;
  /**
   * What a character adds to DEX: `party_members.initiative_bonus` plus Jack of
   * All Trades. Absent for a creature that adds nothing (monsters, companions).
   */
  initiative_extra?: number;
  /** An active Wild Shape form, whose DEX score replaces the character's. */
  wildshape?: Pick<WildshapeState, "beast_dex"> | null;
}

/** The d20 modifier an initiative roll adds, before conditions. Also the turn order's tie-break. */
export function initiativeModifier(c: InitiativeSource): number {
  if (c.initiative_bonus !== undefined && c.initiative_bonus !== null) return c.initiative_bonus;
  const dexMod = c.wildshape ? abilityMod(c.wildshape.beast_dex) : c.dex_mod;
  return c.initiative_extra === undefined ? dexMod : dexMod + c.initiative_extra;
}

/** What an initiative roll knows of a creature beyond its source numbers: conditions, and where the caller has them, features. */
export type InitiativeCreature = InitiativeSource & {
  conditions: readonly AppliedCondition[];
  surprised?: boolean;
  /**
   * The features the creature holds (`characterInitiativeSource` carries a character's). Their advantage, dice and floor reach the
   * roll. A `RunCombatant` has none: a fight's initiative is judged by conditions only until the combatant carries them (#911 wave 8).
   */
  features?: readonly EngineFeature[];
  proficiencyBonus?: number;
  level?: number;
  abilityScores?: Record<AbilityKey, number>;
  /** The toggles switched on (`activeToggles`): a feature's initiative bonus or advantage that asks for one applies. */
  toggles?: readonly string[];
  /** What its worn gear does and what it wears (`d20GearOf`): read when the roll is made, never baked into `initiative_extra`. */
  items?: D20Creature["items"];
  wearing?: D20Creature["wearing"];
  /** What the custom rules of its table do to it now (`ruleExtrasOf`): a level of a tracker that gives disadvantage on checks reaches the roll. */
  rules?: D20Creature["rules"];
  trackers?: D20Creature["trackers"];
  /** How burdened it is under the Encumbrance rule (`D20Creature.burden`): Heavily encumbered gives disadvantage on a Dexterity check, and so on initiative. */
  burden?: D20Creature["burden"];
};

/**
 * An initiative roll, as the engine answers it for a Dexterity check without proficiency: the mode (disadvantage where a
 * condition imposes it on ability checks: Poisoned, Frightened, 2014 Exhaustion; a feature's advantage, Feral Instinct; a 2024
 * creature that is surprised, SRD 5.2 "Surprise": "Disadvantage on the Initiative roll", where the 2014 rules cost a surprised
 * creature its first turn instead, `losesFirstTurnToSurprise`; the DM's mode; the player's pick), and the dice and the floor the
 * features add. `ruleset` is the edition whose rules apply (the table's).
 *
 * `modifier` is the whole number added to the die: the source's modifier plus what the CONDITIONS (the 2024 Exhaustion penalty)
 * and the worn GEAR add. What a feature adds as a flat bonus (Alert, Jack of All Trades) is already in `initiative_extra`, baked when the
 * combatant joined (`characterInitiativeExtra`), so it is left out of `modifier` and nothing is added twice. `bonus`, `dice` and
 * `floor` are the full answer's; `dice` and `floor` are for the caller to roll and apply (`rollInitiativeValue`).
 */
export function initiativeRoll(c: InitiativeCreature, ruleset: RulesetKey, picks: { dmMode?: RollMode; playerMode?: RollMode } = {}): D20Answer & { modifier: number } {
  const situation: Sourced[] = [];
  if (ruleset === "2024" && c.surprised === true) situation.push(situational("surprised", "Surprised", "disadvantage", { roll: "initiative" }));
  situation.push(...pickedModes({ dm: picks.dmMode, player: picks.playerMode }));
  const ctx = { ruleset, test: { roll: "initiative" }, situation } as const;
  const withoutFeatures: D20Creature = { conditions: c.conditions, proficiencyBonus: c.proficiencyBonus, level: c.level, abilityScores: c.abilityScores, toggles: c.toggles, items: c.items, wearing: c.wearing, rules: c.rules, trackers: c.trackers, burden: c.burden };
  const answer = askD20(d20Subject({ ...withoutFeatures, features: c.features }), ctx);
  const unbaked = c.features === undefined || c.features.length === 0 ? answer.bonus : askD20(d20Subject(withoutFeatures), ctx).bonus;
  return { ...answer, modifier: initiativeModifier(c) + unbaked };
}

/**
 * Whether a creature cannot act in this round because it was surprised. PHB 2014 ch. 9 "Surprise": a surprised
 * creature cannot move or take an action on its first turn of the combat, and cannot take a reaction until that turn
 * ends. SRD 5.2 "Surprise" has no such loss (only Disadvantage on the Initiative roll), so under 2024 this is never
 * true. The first turn of the combat is round 1; the flag lifts when that turn ends (`next_turn`).
 */
export function losesFirstTurnToSurprise(c: { surprised?: boolean }, ruleset: RulesetKey, round: number): boolean {
  return ruleset === "2014" && round === 1 && c.surprised === true;
}

/** The six ability scores a character has. */
type CharacterScores = Pick<PartyMember, "str" | "dex" | "con" | "int" | "wis" | "cha">;

/** The toggles a character has switched on; none for a source that holds no choices. */
function togglesOf(member: Partial<Pick<PartyMember, "class_choices">>): string[] {
  return member.class_choices === undefined ? [] : [...activeToggles(member.class_choices)];
}

/** The scores an effect's ability amount reads: the character's own, with a worn Wild Shape form's DEX in place of theirs (both editions). */
function scoresWorn(member: CharacterScores, wildshape: Pick<WildshapeState, "beast_dex"> | null | undefined): CharacterScores {
  return { str: member.str, dex: wildshape ? wildshape.beast_dex : member.dex, con: member.con, int: member.int, wis: member.wis, cha: member.cha };
}

/**
 * What a character adds to DEX for initiative: `initiative_bonus` (Alert and similar) and every flat bonus a feature gives an
 * initiative roll (Jack of All Trades 2014; SRD 5.2's covers a skill check only, so not this; a Gloom Stalker's Wisdom
 * modifier), asked of the engine as an initiative roll with the character's real scores (a worn Wild Shape form's DEX in place of
 * theirs). Baked into the combatant when it joins; `initiativeRoll` does not add it again.
 */
export function characterInitiativeExtra(
  member: Pick<PartyMember, "initiative_bonus" | "proficiency_bonus"> & CharacterScores & Partial<Pick<PartyMember, "class_choices">>,
  jack: JackOfAllTrades,
  wildshape?: Pick<WildshapeState, "beast_dex"> | null,
): number {
  const features = askD20(d20Subject({ conditions: [], features: jack.features, proficiencyBonus: member.proficiency_bonus, abilityScores: scoresWorn(member, wildshape), toggles: togglesOf(member) }), { ruleset: jack.ruleset, test: { roll: "initiative" } });
  return member.initiative_bonus + features.bonus;
}

/**
 * A character's own initiative, as a printed sheet shows it: their own DEX and
 * what they add to it, with no Wild Shape form and no passing condition.
 */
export function ownInitiativeModifier(
  member: Pick<PartyMember, "initiative_bonus" | "proficiency_bonus"> & CharacterScores & Partial<Pick<PartyMember, "class_choices">>,
  jack: JackOfAllTrades,
): number {
  return initiativeModifier({ dex_mod: abilityMod(member.dex), initiative_extra: characterInitiativeExtra(member, jack) });
}

/**
 * A character, as an initiative source: their own DEX, what they add to it,
 * the Wild Shape form they wear, and their conditions. The combatant a fight
 * builds for them carries the same fields (`buildRunCombatants`).
 */
export function characterInitiativeSource(
  member: Pick<PartyMember, "initiative_bonus" | "proficiency_bonus" | "wildshape_state" | "conditions"> & CharacterScores & Partial<Pick<PartyMember, "class_choices">>,
  jack: JackOfAllTrades,
): InitiativeCreature & { conditions: readonly AppliedCondition[] } {
  return {
    dex_mod: abilityMod(member.dex),
    initiative_extra: characterInitiativeExtra(member, jack, member.wildshape_state),
    wildshape: member.wildshape_state,
    conditions: member.conditions,
    features: jack.features,
    proficiencyBonus: member.proficiency_bonus,
    abilityScores: scoresWorn(member, member.wildshape_state),
    toggles: togglesOf(member),
  };
}

/**
 * Whether a creature cannot take a reaction because it is surprised. PHB 2014 ch. 9 "Surprise": "you can't take a
 * reaction until that turn ends". The flag is cleared when the creature's first turn ends, which is exactly when the
 * book lets it react again, so while it is set the reaction is withheld. SRD 5.2 "Surprise" only gives Disadvantage on
 * the Initiative roll, so under 2024 this is never true.
 */
export function cannotReactWhileSurprised(c: { surprised?: boolean }, ruleset: RulesetKey): boolean {
  return ruleset === "2014" && c.surprised === true;
}

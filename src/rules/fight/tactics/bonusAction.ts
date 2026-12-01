// The Bonus Action of an ally's turn (#1021): which feature it spends it on, and the steps that carry that out. One
// `take_turn` plays one turn option, and a Bonus Action is no turn of its own to pick, so the rule is a modifier on the option
// the picker chose: the feature goes before it (a toggle, a heal) or after it (strikes), and `carryOut`
// runs the steps with the rest. Nothing here knows how a feature is paid or rolled, or what it is called: the caller says which ROLES are
// ready (read from the feature's own data, `allies/features.ts`), and `take_turn` carries a `feature` step out.
//
// APP CONVENTION throughout: the books say what each feature does and when it may be used, not when a creature the app plays
// chooses to. Each rule below is a small named block so a maintainer can find and change it. A creature that has none of these
// features, or the picker's choice of a caller-named turn, never reaches this file.
//
// Pure and edge-importable (relative `.ts` imports only).

import type { RunCombatant } from "../../../types/encounter.types.ts";
import type { TurnStep } from "./carryOut.ts";
import type { TurnOption } from "../terrain/options/types.ts";
import type { FeatureRef } from "../allies/features.ts";

/**
 * The roles a Bonus Action can play: a self `heal` (a Bonus Action whose effect heals), a `toggle` that gives a condition, `toggle_extend` (keeping that
 * condition going), `strikes` (a Bonus Action of unarmed strikes that spends from a pool) and `free_strikes` (the same with no cost).
 */
export type BonusFeature = "heal" | "toggle" | "toggle_extend" | "strikes" | "free_strikes";

/** A ready Bonus Action role: the held feature (and sub-action) that pays it, and how many strikes it makes (0 for the others). */
export interface BonusSource {
  ref: FeatureRef;
  strikes: number;
}

/** What the caller knows of the mover and of the turn the picker chose. */
export interface BonusFacts {
  mover: RunCombatant;
  chosen: TurnOption;
  /** Which roles the mover can play right now: a held feature has the role and a use left (null: none). */
  ready: Readonly<Record<Exclude<BonusFeature, "toggle_extend">, BonusSource | null>>;
  /** The held toggle that gives a condition, ready or not (null: none held): what keeps the condition going. */
  heldToggle: BonusSource | null;
  /** The mover bears the condition its toggle gives. */
  toggled: boolean;
  /** The mover is raging under the 2024 rules and it is the turn that would end the Rage (`rage.ts`): an attack roll this turn would extend it, a Bonus Action can too. */
  toggleEndsThisTurn: boolean;
  /** The chosen attack is one a rider of the toggle rides (Rage: a Strength melee weapon attack). */
  toggleRides: boolean;
  /** The chosen turn is the Attack action (an attack from the Actions list, any weapon or none): what Flurry of Blows follows. */
  attackAction: boolean;
  /** The entry the chosen attack swings, for the Bonus Action's own swings at the same target. */
  unarmedAction: string;
}

export interface BonusChoice {
  feature: BonusFeature;
  when: "before" | "after";
  reason: string;
  /** What pays it: the toggle's feature for `toggle` and `toggle_extend`, the role's source otherwise. */
  source: BonusSource;
}

/**
 * RULE bonus-action, in this order (a creature has one Bonus Action a turn, PHB 2014 ch. 9 "Bonus Actions"):
 * 1 a self heal (Second Wind) when hurt below half its hit points (kept for when it matters, not on a scratch, and a short-rest use), before the turn;
 * 2 a toggle that gives a condition (Rage) at the first turn it is about to fight with an attack one of the toggle's riders rides (the damage and resistance are worth the use
 *   only when there is a blow to land; once the condition is on it does not start again), before the turn;
 * 2b (2024 "Rage") the Bonus Action that keeps that condition going when it would end this turn and the turn chosen makes no attack roll to extend it with;
 * 3 a costed Bonus Action of unarmed strikes (Flurry of Blows) after the Attack action, while its pool has points left (PHB 2014 "Flurry of Blows": "immediately after you take the Attack
 *   action on your turn", with any attack, and PHB 2024 the same: it asks no monk weapon);
 * 4 a free one (the Martial Arts Bonus Action), an unarmed strike after the Attack action made with an unarmed strike or a monk weapon, when there is no point to spend
 *   on the costed one (PHB 2014 "Martial Arts": "when you use the Attack action with an unarmed strike or a monk weapon"; PHB 2024: only Unarmed Strikes or Monk weapons).
 *   The caller offers it only while the bare hands are trained (`monkTraining`: no armor or shield and every weapon held a monk weapon), so every attack such a creature makes is one of those.
 * Null when none applies. Only an attack turn takes a toggle or strikes; a heal comes with any turn.
 */
export function chooseBonusAction(f: BonusFacts): BonusChoice | null {
  if (f.mover.bonus_used === true || f.mover.hp <= 0) return null;
  const attacking = f.chosen.kind === "attack" && f.chosen.attack !== null;
  if (f.ready.heal !== null && f.mover.max_hp > 0 && f.mover.hp * 2 < f.mover.max_hp) {
    return { feature: "heal", when: "before", source: f.ready.heal, reason: `Heal: at ${f.mover.hp} of ${f.mover.max_hp} hit points it is below half.` };
  }
  if (attacking && f.ready.toggle !== null && !f.toggled && f.toggleRides) {
    return { feature: "toggle", when: "before", source: f.ready.toggle, reason: "Toggle: an attack its riders ride is in reach and it is not on yet." };
  }
  if (!attacking && f.toggled && f.toggleEndsThisTurn && f.heldToggle !== null) {
    return { feature: "toggle_extend", when: "after", source: f.heldToggle, reason: "Toggle: it would end this turn, and this turn makes no attack to carry it on, so the Bonus Action extends it." };
  }
  if (attacking && f.attackAction && f.ready.strikes !== null) return { feature: "strikes", when: "after", source: f.ready.strikes, reason: `Strikes: it has points to spend on ${f.ready.strikes.strikes} more unarmed strikes.` };
  if (attacking && f.attackAction && f.ready.free_strikes !== null) return { feature: "free_strikes", when: "after", source: f.ready.free_strikes, reason: `Strikes: ${f.ready.free_strikes.strikes} more unarmed strikes as a Bonus Action.` };
  return null;
}

/** The steps of a chosen Bonus Action, to run before or after the turn's own steps (`when`). A swing is at the target of the chosen attack. */
export function bonusSteps(choice: BonusChoice, targetId: string | null, unarmedAction: string): TurnStep[] {
  const swings = (): TurnStep[] => Array.from({ length: choice.source.strikes }, () => ({ type: "swing", list: "actions", action: unarmedAction, targetId: targetId as string }));
  switch (choice.feature) {
    case "heal":
    case "toggle":
    case "toggle_extend":
      return [{ type: "feature", feature: choice.feature, ref: choice.source.ref, targetId: null }, { type: "use", slot: "bonus" }];
    case "strikes":
      return targetId === null ? [] : [{ type: "feature", feature: "strikes", ref: choice.source.ref, targetId }, ...swings(), { type: "use", slot: "bonus" }];
    case "free_strikes":
      return targetId === null ? [] : [...swings(), { type: "use", slot: "bonus" }];
  }
}

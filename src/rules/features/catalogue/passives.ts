import type { PassiveEffect } from "../../../systems/dnd5e/engine/effects.types.ts";

/**
 * Jack of All Trades: half the proficiency bonus, rounded down, on a check made without it (#911 wave 2b).
 * PHB 2014 / SRD 5.1: any ability check, so a plain check and initiative too.
 */
export const JACK_OF_ALL_TRADES_EFFECT: PassiveEffect = {
  kind: "d20_bonus",
  test: { roll: "check", unproficient_only: true },
  add: [{ kind: "proficiency", multiplier: 0.5 }],
};

/** SRD 5.2: only "a check that uses a skill proficiency you lack", so not a plain ability check or initiative. */
export const JACK_OF_ALL_TRADES_2024_EFFECT: PassiveEffect = {
  kind: "d20_bonus",
  test: { roll: "check", unproficient_only: true, skill_only: true },
  add: [{ kind: "proficiency", multiplier: 0.5 }],
};

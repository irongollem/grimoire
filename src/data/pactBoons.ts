import type { PassiveEffect } from "../systems/dnd5e/engine/effects.types.ts";

/**
 * 2014 Warlock Pact Boons (SRD 5.1). The name is what a character stores (`class_choices.pact_boon`). An option says what it does only as far
 * as the engine's vocabulary can say it exactly (`passive`), as a fighting style does; the rules text is the feature row's description.
 * Pact of the Blade unlocks the pact weapon, which the invocations that name one (Thirsting Blade) read.
 */
export interface PactBoonOption {
  name: string;
  /** Stable, for the id the option is granted under. */
  key: string;
  passive?: readonly PassiveEffect[];
}

export const PACT_BOON_OPTIONS_2014: readonly PactBoonOption[] = [
  { name: "Pact of the Chain", key: "pact-of-the-chain" },
  { name: "Pact of the Blade", key: "pact-of-the-blade", passive: [{ kind: "unlocks", system: "pact_weapon" }] },
  { name: "Pact of the Tome", key: "pact-of-the-tome" },
];

/** 2014 Warlock Pact Boon names (SRD 5.1). */
export const PACT_BOONS_2014: readonly string[] = PACT_BOON_OPTIONS_2014.map((o) => o.name);

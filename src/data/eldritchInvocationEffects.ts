import type { PassiveEffect } from "../systems/dnd5e/engine/effects.types.ts";

/**
 * What an Eldritch Invocation does as an effect the engine can read, by the invocation's name (Thirsting Blade's second attack). `key` is stable, for
 * the id it is granted under. An invocation that is not here does nothing the engine can do. Apart from the invocations' texts
 * (`eldritchInvocations.ts`), because the rules are read on every start and the texts only where they are shown.
 */
export const ELDRITCH_INVOCATION_EFFECTS: ReadonlyMap<string, { key: string; passive: readonly PassiveEffect[] }> = new Map([
  ["Thirsting Blade", { key: "thirsting-blade", passive: [{ kind: "attacks_per_action", count: { "5": 2 }, only: "pact_weapon" }] }],
]);

// Stand-ins for the composables that read the table's optional rules (#911 wave 10b), for tests that mount a screen without a query client: a
// table that plays without Encumbrance and without Flanking, as every test did before the rules reached the rolls. Use as
// `vi.mock("@/composables/party/useCarryBurden", async () => (await import("@/test/optionalRulesFake")).carryBurdenFake())`.
import { ref } from "vue";

/** `useCarryBurden` for a table with the rule off: no burden is ever claimed. */
export function carryBurdenFake() {
  return { useCarryBurden: () => ({ enabled: ref(false), burdenFor: () => undefined, burdenOfGranted: () => undefined, settled: async () => undefined }) };
}

/** `useFlanking` for a table with the rule off: no roll is asked about flanking. */
export function flankingFake() {
  return { useFlanking: () => ({ flanking: {} }) };
}

/** `useOptionalRules`' rule switch with every optional rule off, for a test whose screen asks `useIsRuleEnabled` and has no query client. */
export function optionalRulesOffFake() {
  return { useIsRuleEnabled: () => ref(false) };
}

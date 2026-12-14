import { TEST_RUN, type TestRun } from "@/composables/encounters/useTestRun";

/** `global.provide` for a component mounted as it sits under a test run's runner (#1437). */
export function underTestRun(active: () => boolean = () => true): Record<symbol, TestRun> {
  return { [TEST_RUN as symbol]: { active, sheets: (members) => members } };
}

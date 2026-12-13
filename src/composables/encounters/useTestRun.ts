/**
 * Whether the screen a write is made from is running a test run (`rules/fight/testRun.ts`). The runner provides it
 * (`provideTestRun`); every write it can reach asks here and does nothing in a rehearsal. Scoped to the runner's
 * component tree on purpose: the chat panel, a character sheet or the AI table open beside it write as always.
 * This module imports nothing of the fight, so the write hooks that ask it stay light.
 */
import { hasInjectionContext, inject, type InjectionKey } from "vue";
import type { PartyMember } from "@/types/party.types";

export interface TestRun {
  active(): boolean;
  /** The characters' sheets as the rehearsal has them; unchanged outside one. */
  sheets(members: PartyMember[]): PartyMember[];
}

export const TEST_RUN: InjectionKey<TestRun> = Symbol("testRun");

const NOT_A_TEST_RUN: TestRun = { active: () => false, sheets: (members) => members };

/** Call from a setup (a component's or a composable's): the answer is read later, when the write is made. */
export function useTestRun(): TestRun {
  return hasInjectionContext() ? inject(TEST_RUN, NOT_A_TEST_RUN) : NOT_A_TEST_RUN;
}

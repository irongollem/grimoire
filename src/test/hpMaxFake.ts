// A stand-in for `@/composables/party/useHpMax` in tests that mount a screen without a query client. It runs the real rules
// (`characterHpMax`) over the features the test hands it, so a test sees what a feature, or a condition, does to the maximum.
// With no features the maximum is the stored number. Use it as
// `vi.mock("@/composables/party/useHpMax", async () => (await import("@/test/hpMaxFake")).hpMaxFake())`.
import { computed, ref, toValue, type MaybeRefOrGetter } from "vue";
import { characterHpMax, hpMaxTip, shownHp, type HpMax } from "@/rules/hpMax";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";
import type { AppliedCondition } from "@/types/condition.types";

interface Stored {
  max_hp: number;
  current_hp: number;
  conditions?: readonly AppliedCondition[] | null;
}

/** Dwarven Toughness: 1 hit point per level. */
export const TOUGHNESS: EngineFeature = {
  feature: { id: "dwarven-toughness", name: "Dwarven Toughness" },
  mechanics: { passive: [{ kind: "hp_max", add: [{ kind: "level", of: "character", per: 1 }] }] },
};

export function hpMaxFake(input: { features?: readonly EngineFeature[]; level?: number; known?: () => boolean } = {}) {
  const { features = [], level = 5, known = () => true } = input;
  const maxOf = (m: Stored, conditions?: readonly AppliedCondition[]): HpMax =>
    characterHpMax({ member: m, creature: { conditions: conditions ?? m.conditions ?? [], features, level }, ruleset: "2014" });
  const hpOf = (m: Stored, conditions?: readonly AppliedCondition[]) => {
    const hp = maxOf(m, conditions);
    return { max: hp.max, current: shownHp(m.current_hp, hp.max), tip: hpMaxTip(hp), parts: hp.parts, known: known() };
  };
  return {
    useHpMax: () => ({ hpFor: hpOf, hpMaxFor: maxOf, isReady: ref(true), isKnown: known, settled: async () => {}, readyToWrite: async () => known() }),
    useMemberHpMax: (member: MaybeRefOrGetter<Stored>) => ({
      hp: computed(() => hpOf(toValue(member))),
      hpWith: (conditions?: readonly AppliedCondition[]) => hpOf(toValue(member), conditions),
      settled: async () => {},
      readyToWrite: async () => known(),
    }),
    useCombatantHpMax: () => ({
      maxOf: (c: { max_hp: number; conditions: readonly AppliedCondition[] }) => characterHpMax({ member: c, creature: { conditions: c.conditions }, ruleset: "2014" }).max,
      hpOf: (c: { hp: number; max_hp: number; conditions: readonly AppliedCondition[] }) => {
        const max = characterHpMax({ member: { max_hp: c.max_hp }, creature: { conditions: c.conditions }, ruleset: "2014" }).max;
        return { hp: shownHp(c.hp, max), max };
      },
    }),
  };
}

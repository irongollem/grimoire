import { beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, ref, toValue, type Ref } from "vue";
import { useRestComesBack } from "./useRestComesBack";
import type { PartyMember } from "@/types/party.types";

const state = vi.hoisted(() => ({ hpKnown: true, spellsFor: [] as Array<Ref<string | null>> }));

vi.mock("@/composables/features/useGrantedClassFeatures", () => ({ useMemberGrants: () => ({ granted: ref([]) }) }));
vi.mock("@/composables/party/useCharacterSpells", () => ({
  useCharacterSpells: (id: Ref<string | null>) => {
    state.spellsFor.push(id);
    return { data: ref([]) };
  },
}));
vi.mock("@/composables/party/useHpMax", async () => (await import("@/test/hpMaxFake")).hpMaxFake({ known: () => state.hpKnown }));
vi.mock("@/composables/rules/useOptionalRules", () => ({ useIsRuleEnabled: () => ref(false) }));

const hero = {
  id: "pm1", ruleset: "2014", max_hp: 30, current_hp: 10, conditions: [], resources_used: {}, wildshapes_used: 0,
  wildshape_state: null, death_save_successes: 0, death_save_failures: 0,
} as unknown as PartyMember;

const read = (rest: "short" | "long" | null, hitDiceBack?: () => number | null) =>
  effectScope().run(() => useRestComesBack(() => hero, () => rest, () => [], { hitDiceBack }))!;

beforeEach(() => {
  state.hpKnown = true;
  state.spellsFor = [];
});

describe("useRestComesBack", () => {
  // Bug caught: a long rest saying "Nothing to recover" while the maximum it heals to is still loading; a short rest,
  // which heals by its dice, held back by the same wait.
  it("waits for the hit point maximum before a long rest only", () => {
    state.hpKnown = false;
    expect(read("long").known.value).toBe(false);
    expect(read("short").known.value).toBe(true);
  });

  // Bug caught: hit dice not loaded yet read as none to give back.
  it("is not known while the caller's hit dice are not", () => {
    const loading = read("long", () => null);
    expect(loading.known.value).toBe(false);
    expect(loading.comesBack.value).toEqual([]);
    expect(read("long", () => 2).comesBack.value.map((back) => back.kind)).toEqual(["hit_points", "hit_dice"]);
  });

  // Bug caught: every Hearth and closed dialog reading the spell list with no rest to say anything about.
  it("reads no spells without a rest", () => {
    read(null);
    expect(toValue(state.spellsFor[0])).toBeNull();
  });
});

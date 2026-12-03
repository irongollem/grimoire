import { describe, expect, it, vi } from "vitest";
vi.mock("@/composables/party/useMemberScores", async () => (await import("@/test/memberScoresFake")).memberScoresFake());
import { ref } from "vue";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { useRiderChoice } from "@/composables/features/useRiderChoice";
import type { PartyMember } from "@/types/party.types";

vi.mock("@/composables/features/useFeatureUses", () => ({ useFeatureUses: () => ({ spend: vi.fn(), payable: () => true, pools: ref([]) }) }));
vi.mock("@/composables/features/useSpendFeatureSpellSlot", () => ({ useSpendFeatureSpellSlot: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: (_e: unknown, m: string) => m }) }));

const member = {
  id: "pm", str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, proficiency_bonus: 2,
  spell_slots: [{ level: 3, max: 2, used: 0, pool: "spellcasting", recovery: "long" }],
} as unknown as PartyMember;

describe("useRiderChoice", () => {
  // Bug: a spell roll asked for riders at the lowest slot's level, so slot-scaled dice followed a slot that was never cast with.
  it("asks for riders at the chosen slot's level for a weapon, and at no level for a spell", () => {
    const riders = vi.fn(() => []);
    const features = { riders, pools: ref([]), levelsSpent: ref(1) } as unknown as CharacterFeatures;
    const attack = { kind: "spell", level: 1 } as const;
    expect(useRiderChoice({ member, features, attack }).offered.value).toEqual([]);
    expect(riders).toHaveBeenLastCalledWith(attack, 3);
    expect(useRiderChoice({ member, features, attack, slotScaling: false }).offered.value).toEqual([]);
    expect(riders).toHaveBeenLastCalledWith(attack, undefined);
  });
});

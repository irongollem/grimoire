import { describe, expect, it, vi } from "vitest";
import { computed } from "vue";
import type { PartyMember } from "@/types/party.types";

vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: vi.fn() }) }));

import { useLevelUpHitPoints } from "./useLevelUpHitPoints";

function hp(firstClass: boolean, over: Partial<PartyMember> = {}) {
  const member = { max_hp: 8, con: 14, hit_dice_remaining: 0, ...over } as PartyMember;
  return useLevelUpHitPoints({
    member: () => member, hitDie: computed(() => 10), subclassHpBonus: computed(() => 0),
    nextLevel: computed(() => 1), firstClass: computed(() => firstClass),
  });
}

describe("useLevelUpHitPoints", () => {
  // Bug caught (#1309): a classless character taking its first class got the average (6 + 2) added to its 8, not the
  // creation value (10 + 2); the gain is 12 - 8 so the new max is the hit die's maximum + CON.
  it("takes a first class to the hit die's maximum + CON, as the change from the current max", () => {
    expect(hp(true).hpGain.value).toBe(12 - 8);
  });

  it("keeps the average rule for a later level", () => {
    expect(hp(false, { max_hp: 30 }).hpGain.value).toBe(6 + 2);
  });
});

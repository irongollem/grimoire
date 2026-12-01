import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GrantedFeature } from "@/rules/features/characterFeatures";

const grantsReady = ref(true);
let granted: GrantedFeature[] = [];
const gate = { settled: Promise.resolve() as Promise<void> };
vi.mock("@/composables/features/useGrantedClassFeatures", () => ({
  useCampaignGrants: () => ({ ready: grantsReady, grantedFor: () => (grantsReady.value ? granted : []), settled: () => gate.settled }),
}));
vi.mock("@/composables/items/usePartyInventory", () => ({ usePartyInventory: () => ({ data: ref([]), isSuccess: ref(true) }) }));
vi.mock("@/composables/items/useItems", () => ({ usePlayerItemProjection: () => ({ data: ref([]) }) }));
vi.mock("@/composables/items/useStoredItemRefs", () => ({ useStoredItemRefs: () => ({ items: ref([]), isLoading: ref(false), isError: ref(false) }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: true }) }));

import { useArmorClass } from "./useArmorClass";

const member = {
  id: "m", ruleset: "2014" as const, level: 3, unspent_levels: 0, proficiency_bonus: 2, str: 10, dex: 14, con: 12, int: 10, wis: 10, cha: 10,
  class_choices: {}, level_choices: {}, origin_grants: { species: null, background: null }, rule_effects: [], conditions: [],
};

const shell: GrantedFeature = {
  feature: { id: "shell", name: "Natural Armor" } as GrantedFeature["feature"],
  mechanics: { passive: [{ kind: "ac_base", label: "Natural Armor", base: 17, add: [], allows_shield: true }] },
  grant: { kind: "granted", atLevel: null },
  scalingValue: null,
};

beforeEach(() => {
  grantsReady.value = true;
  granted = [];
  gate.settled = Promise.resolve();
});

describe("useArmorClass", () => {
  // Bug caught: AC worked out from gear alone, so a feature's base (a shell's 17) never reached the sheet.
  it("works out AC from the features the character holds", () => {
    const { acFor } = useArmorClass();
    expect(acFor(member)).toBe(12);
    granted = [shell];
    expect(acFor(member)).toBe(17);
  });

  // Bug caught: the member's own Mage Armor ignored, or a combatant's conditions ignored in favour of the sheet's.
  it("counts the member's conditions, and a live combatant's own when given", () => {
    const { acFor } = useArmorClass();
    expect(acFor({ ...member, conditions: [{ name: "Mage Armor" }] })).toBe(15);
    expect(acFor(member, [{ name: "Mage Armor" }])).toBe(15);
    expect(acFor({ ...member, conditions: [{ name: "Mage Armor" }] }, [])).toBe(12);
  });

  // Bug caught: a Shield of Faith counted once by the engine and again on top.
  it("counts a boon's AC once", () => {
    const { acFor } = useArmorClass();
    expect(acFor(member, [{ name: "Shield of Faith", grants: { ac: 2 } }])).toBe(14);
  });

  // Bug caught: a roll scored on the AC of a character whose features had not loaded (nothing granted reads as the lower number).
  it("is ready only once the grants have loaded, and settles on them", async () => {
    grantsReady.value = false;
    let release!: () => void;
    gate.settled = new Promise<void>((resolve) => { release = resolve; });
    const { isReady, settled } = useArmorClass();
    expect(isReady.value).toBe(false);
    let done = false;
    void settled().then(() => { done = true; });
    await Promise.resolve();
    expect(done).toBe(false);
    release();
    await gate.settled;
    await Promise.resolve();
    expect(done).toBe(true);
  });
});

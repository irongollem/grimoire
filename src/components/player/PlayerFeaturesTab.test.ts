import { shallowMount } from "@vue/test-utils";
import { computed, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import type { FeatureMechanics } from "@/rules/features/mechanics.types";
import type { ResourcePool } from "@/rules/features/characterFeatures";
import type { PartyMember } from "@/types/party.types";
import PlayerFeaturesTab from "./PlayerFeaturesTab.vue";

const state = vi.hoisted(() => ({
  granted: { value: [] as unknown[] },
  pools: { value: [] as unknown[] },
  ruleset: "2024",
  updateMember: vi.fn(),
}));

vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: vi.fn() }) }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/party/useCharacterRuleset", () => ({ rulesetRules: () => "2024 rules" }));
vi.mock("@/composables/rules/useRuleset", () => ({ useRuleset: () => ({ ruleset: computed(() => state.ruleset) }) }));
vi.mock("@/composables/rules/useBackgrounds", () => ({ useBackground: () => ({ data: ref(null) }) }));
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutate: vi.fn(), mutateAsync: state.updateMember }) }));
vi.mock("@/composables/rules/useSpecies", () => ({ useAllSpecies: () => ({ data: ref([]) }) }));
vi.mock("@/composables/features/useSpeciesGrants", () => ({ useSpeciesTraits: () => ({ rowsOf: () => [] }) }));
vi.mock("@/composables/party/useMetamagic", () => ({ useMetamagicOptions: () => ({ optionsByName: ref(new Map()) }) }));
vi.mock("@/composables/player/useRulesetReviews", () => ({
  useRulesetReviews: () => ({ data: ref([]) }),
  useAcknowledgeRulesetReviews: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/features/useCharacterFeatures", () => ({
  useCharacterFeatures: () => ({
    granted: computed(() => state.granted.value),
    pools: computed(() => state.pools.value),
    isPending: ref(false),
    error: ref(null),
  }),
}));
vi.mock("@/composables/features/useFeatureUses", () => ({
  useFeatureUses: () => ({ remaining: () => 3, spend: vi.fn(), restore: vi.fn() }),
}));
vi.mock("@/composables/party/useArtificerState", () => ({
  useArtificerState: () => ({
    memberInventoryItems: ref([]), knownInfusions: ref([]), localActiveInfusions: ref([]), availableInfusionsToLearn: ref([]),
    learnInfusion: vi.fn(), applyInfusion: vi.fn(), removeActiveInfusionByName: vi.fn(), saveInfusionText: vi.fn(),
  }),
}));

const pool = (key: string, label: string): ResourcePool => ({ key, label, max: 5, recharge: "long", shortRestRegain: null, pool: true, sources: [] });

/** A feature a class grants, holding the pool `key`, at a class level. */
function held(className: string, classLevel: number, key: string): GrantedFeature {
  const mechanics: FeatureMechanics = { uses: { key, label: key, amount: { kind: "class_level", multiplier: 1 }, recharge: "long", pool: true } };
  return {
    feature: { id: `${className}-${key}`, name: key } as GrantedFeature["feature"],
    mechanics,
    grant: { kind: "class", className, subclassName: null, classLevel, levelsGained: [classLevel] },
    scalingValue: null,
  };
}

function mountTab() {
  return shallowMount(PlayerFeaturesTab, { props: { member: { id: "m1", name: "Mira", class_choices: {}, ruleset: state.ruleset } as unknown as PartyMember } });
}
const titles = (w: ReturnType<typeof mountTab>) => w.findAllComponents({ name: "PlayerExpandableList" }).map((c) => c.props("title"));

describe("PlayerFeaturesTab: a rule belongs to whoever holds the feature", () => {
  beforeEach(() => { state.granted.value = []; state.pools.value = []; state.ruleset = "2024"; });

  // Bug caught: the Innate Sorcery card keyed on the class name "Sorcerer" (and only official ones), so a custom class that grants the pool had no card.
  it("a custom class that grants Innate Sorcery gets its card at its level", () => {
    state.granted.value = [held("Wild Mage", 9, "innate_sorcery")];
    state.pools.value = [pool("innate_sorcery", "Innate Sorcery")];
    const card = mountTab().findComponent({ name: "PlayerSorcererFeatures" });
    expect(card.exists()).toBe(true);
    expect(card.props("level")).toBe(9);
  });

  // Bug caught: a class that is merely named Sorcerer, holding no pool, got the card.
  it("a class named Sorcerer that holds neither pool gets no Innate Sorcery card", () => {
    state.granted.value = [held("Sorcerer", 9, "something_else")];
    expect(mountTab().findComponent({ name: "PlayerSorcererFeatures" }).exists()).toBe(false);
  });

  // Bug caught: sorcery points alone brought Innate Sorcery with them.
  it("a class that grants only sorcery points gets no Innate Sorcery card", () => {
    state.granted.value = [held("Wild Mage", 9, "sorcery_points")];
    expect(mountTab().findComponent({ name: "PlayerSorcererFeatures" }).exists()).toBe(false);
  });

  // Bug caught: a feat carrying a few sorcery points made its bearer a sorcerer.
  it("a feat with a use of Innate Sorcery does not make a sorcerer", () => {
    const feat = { ...held("x", 0, "innate_sorcery"), grant: { kind: "feat", via: "level", atLevel: 4 } } as GrantedFeature;
    state.granted.value = [feat];
    expect(mountTab().findComponent({ name: "PlayerSorcererFeatures" }).exists()).toBe(false);
  });

  it("the Innate Sorcery card is a 2024 rule", () => {
    state.ruleset = "2014";
    state.granted.value = [held("Sorcerer", 9, "innate_sorcery")];
    expect(mountTab().findComponent({ name: "PlayerSorcererFeatures" }).exists()).toBe(false);
  });

  // Bug caught: the ki list keyed on a class named Monk, so a Monk without the pool got it and a custom class with ki did not.
  it("a class named Monk without the ki pool gets no ki list", () => {
    state.granted.value = [held("Monk", 8, "other_pool")];
    expect(titles(mountTab())).not.toContain("Ki Abilities");
  });

  it("whoever holds the ki pool gets the list, titled by the pool's own name", () => {
    state.granted.value = [held("Disciple", 8, "ki_points")];
    state.pools.value = [pool("ki_points", "Focus Points")];
    expect(titles(mountTab())).toContain("Focus Points Abilities");
  });

  // Bug caught: the maneuvers card appeared for a Fighter named by subclass text, not for whoever holds the superiority dice.
  it("maneuvers are for whoever holds the superiority dice, at that class's level", () => {
    expect(mountTab().findComponent({ name: "PlayerBattleMasterManeuvers" }).exists()).toBe(false);
    state.granted.value = [held("Warlord", 7, "superiority_dice")];
    expect(mountTab().findComponent({ name: "PlayerBattleMasterManeuvers" }).exists()).toBe(true);
  });

  it("infusions are for whoever holds the infusion slots", () => {
    expect(mountTab().findComponent({ name: "PlayerArtificerInfusions" }).exists()).toBe(false);
    state.granted.value = [held("Tinkerer", 2, "infusion_slots")];
    expect(mountTab().findComponent({ name: "PlayerArtificerInfusions" }).exists()).toBe(true);
  });
});

describe("PlayerFeaturesTab: a choice the character was owed (#1391)", () => {
  const rangerChoices = { feats: ["asi-feat"], subclass: "Beast Master" };
  function mountAs(props: { canManage?: boolean; minding?: boolean }) {
    return shallowMount(PlayerFeaturesTab, {
      props: { member: { id: "m1", name: "Mira", class_choices: rangerChoices, ruleset: "2014" } as unknown as PartyMember, ...props },
    });
  }
  const panel = (w: ReturnType<typeof mountAs>) => w.findComponent({ name: "CharacterFeaturesPanel" });

  beforeEach(() => state.updateMember.mockReset());

  // Bug caught: saving the pick replaced class_choices with just the new key, wiping the feat and subclass already stored.
  it("saving a pick adds it to class_choices and keeps what is already there", async () => {
    await panel(mountAs({ canManage: true })).props("saveChoice")!("fighting_style", ["dueling"]);
    expect(state.updateMember).toHaveBeenCalledWith({
      id: "m1",
      update: { class_choices: { feats: ["asi-feat"], subclass: "Beast Master", fighting_style: ["dueling"] } },
    });
  });

  // Bug caught: a caretaker was offered the choice, and the server then refused their write.
  it("offers no way to choose to someone minding the character, or to a reader", () => {
    expect(panel(mountAs({ canManage: true, minding: true })).props("saveChoice")).toBeUndefined();
    expect(panel(mountAs({ canManage: false })).props("saveChoice")).toBeUndefined();
  });
});

import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/composables/party/useMemberScores", async () => (await import("@/test/memberScoresFake")).memberScoresFake());

const entries = ref<Record<string, unknown>[]>([]);
const calls = vi.hoisted(() => ({ order: [] as string[], afterCast: vi.fn() }));
vi.mock("@/composables/party/useCharacterSpells", () => ({
  useCharacterSpellsWithDetails: () => ({ data: entries }),
  useRemoveCharacterSpellById: () => ({ mutate: vi.fn(), isPending: ref(false) }),
}));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref([{ id: "pm", int: 16, proficiency_bonus: 3, spell_slots: [] }]) }), useCastCharacterSpell: () => ({ mutateAsync: vi.fn(() => { calls.order.push("cast"); return Promise.resolve({}); }), isPending: ref(false) }), usePutSpellEffect: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }) }));
vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: () => ({ data: ref([]) }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendFlavorMessage: vi.fn(() => Promise.resolve()), sendRoll: vi.fn() }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/party/useConcentration", () => ({ useConcentration: () => ({ prepareConcentration: vi.fn(() => Promise.resolve({ spellId: "srd_srd_fly", spellName: "Fly", castAtLevel: 3, startedRound: null, appliedEffectIds: [] })) }) }));
const promptRoll = vi.hoisted(() => vi.fn());
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll }) }));
vi.mock("@/composables/features/useFeatureUses", () => ({ useFeatureUses: () => ({ spend: vi.fn(), payable: () => true, pools: ref([]) }) }));
vi.mock("@/composables/features/useSpendFeatureSpellSlot", () => ({ useSpendFeatureSpellSlot: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/stores/ui/player", () => ({ usePlayerUiStore: () => ({ playerInnateOpenSources: ["Born Salt"] }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn() }) }));
vi.mock("@/composables/party/useSpellEffectOffer", async () => {
  const { ref: refOf } = await import("vue");
  return {
    useSpellEffectOffer: () => ({
      afterCast: (...args: unknown[]) => { calls.order.push("put on"); return calls.afterCast(...args); },
      confirm: vi.fn(),
      dismiss: vi.fn(),
      dialog: refOf({ open: false, spellName: "", candidates: [], busy: false }),
    }),
  };
});
vi.mock("@/components/spells/PlayerSpellModal.vue", () => ({ default: { template: "<i />" } }));
vi.mock("@/components/spells/SpellEffectResolver.vue", () => ({ default: { template: "<i />" } }));

import PlayerInnateSpells from "./PlayerInnateSpells.vue";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { damageRidersFor, type GrantedFeature } from "@/rules/features/characterFeatures";
import type { DamageRider } from "@/rules/features/mechanics.types";

const entry = (granted_by_feature: string | null) => ({
  id: "cs", spell_id: "srd_light", source_type: "racial", source_label: "Born Salt", uses_per_day: null, uses_remaining: null, granted_by_feature,
  spell: { id: "srd_light", name: "Light", level: 0, school: "evocation", damage_rolls: [], effects: [], healing_dice: null, attack_type: null, mechanics_reviewed: true },
});
const removes = (granted: string | null) => {
  entries.value = [entry(granted)];
  const w = mount(PlayerInnateSpells, {
    props: { partyMemberId: "pm", memberName: "Sal", spellAttackBonus: null, spellSaveDc: null },
    global: { stubs: { AppButton: { props: ["tooltip", "label"], template: "<button :data-tip=\"tooltip\">{{ label }}</button>" } } },
  });
  return w.findAll("[data-tip='Remove innate spell']").length;
};

describe("PlayerInnateSpells", () => {
  // Bug caught: a spell a trait gives could be removed by hand, and the database gave it back at the next level.
  it("offers no removal for a spell a trait gives, and does for one somebody added", () => {
    expect(removes("trait-1")).toBe(0);
    expect(removes(null)).toBe(1);
  });

  // Bug caught: the effect put on before the cast commits, which the database refuses for a concentration spell (the caster is not yet concentrating).
  it("puts what a spell does while it lasts on somebody only after the cast has gone through", async () => {
    calls.order.length = 0;
    calls.afterCast.mockResolvedValue(undefined);
    entries.value = [{ ...entry(null), spell: { ...(entry(null).spell as Record<string, unknown>), id: "srd_srd_fly", name: "Fly", level: 3, concentration: true, while_active: [{ kind: "speed", mode: "fly", op: "add", value: [{ kind: "flat", value: 60 }] }] } }];
    const w = mount(PlayerInnateSpells, {
      props: { partyMemberId: "pm", memberName: "Sal", spellAttackBonus: null, spellSaveDc: null },
      global: { stubs: { AppButton: { props: ["label"], template: "<button>{{ label }}</button>" } } },
    });
    await w.findAll("button").find((b) => b.text() === "Cast")!.trigger("click");
    await flushPromises();
    expect(calls.order).toEqual(["cast", "put on"]);
    expect(calls.afterCast).toHaveBeenCalledWith(expect.objectContaining({ id: "srd_srd_fly" }), "pm");
  });

  const potent: DamageRider = { label: "Potent Spellcasting", dice: { kind: "flat", add: [{ kind: "ability", ability: "int" }] }, applies_to: "cantrip", once_per_turn: false };
  const featuresWith = (riders: DamageRider[]) => ({
    riders: (attack: Parameters<typeof damageRidersFor>[1]) => damageRidersFor(riders.map((rider) => ({ feature: { id: "f", name: rider.label }, mechanics: { riders: [rider] }, scalingValue: null, grant: { kind: "class", classLevel: 5 } }) as unknown as GrantedFeature), attack, new Set()),
    pools: ref([]), levelsSpent: ref(5),
  }) as unknown as CharacterFeatures;
  const damageClick = async (features: CharacterFeatures) => {
    entries.value = [{ ...entry(null), spell: { ...(entry(null).spell as Record<string, unknown>), name: "Fire Bolt", damage_rolls: [{ dice: "1d10", type: "fire" }], attack_type: "ranged_spell" } }];
    const w = mount(PlayerInnateSpells, {
      props: { partyMemberId: "pm", memberName: "Sal", spellAttackBonus: null, spellSaveDc: null, features },
      global: { stubs: { AppButton: { props: ["label"], template: "<button>{{ label }}</button>" } } },
    });
    await w.findAll("button").find((b) => b.text() === "Damage")!.trigger("click");
    await flushPromises();
    return w;
  };

  // Bug caught: an innate cantrip rolled at once, so the caster's cantrip rider was never offered on this tab.
  it("offers the cantrip rider before rolling an innate cantrip, and rolls at once without one", async () => {
    promptRoll.mockReset().mockResolvedValue({ total: 5, modifier: 0, label: "x", breakdown: [], isCrit: false, isFumble: false });
    const w = await damageClick(featuresWith([potent]));
    expect(promptRoll).not.toHaveBeenCalled();
    expect(w.text()).toContain("Potent Spellcasting +3");
    await damageClick(featuresWith([]));
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 10: 1 }, label: "Fire Bolt: 1d10 fire damage" }));
  });
});

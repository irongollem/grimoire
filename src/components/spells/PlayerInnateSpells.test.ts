import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";

const entries = ref<Record<string, unknown>[]>([]);
vi.mock("@/composables/party/useCharacterSpells", () => ({
  useCharacterSpellsWithDetails: () => ({ data: entries }),
  useRemoveCharacterSpellById: () => ({ mutate: vi.fn(), isPending: ref(false) }),
}));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref([]) }), useCastCharacterSpell: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }) }));
vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: () => ({ data: ref([]) }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendFlavorMessage: vi.fn(), sendRoll: vi.fn() }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/party/useConcentration", () => ({ useConcentration: () => ({ prepareConcentration: vi.fn() }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: vi.fn() }) }));
vi.mock("@/stores/ui/player", () => ({ usePlayerUiStore: () => ({ playerInnateOpenSources: ["Born Salt"] }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn() }) }));
vi.mock("@/components/spells/PlayerSpellModal.vue", () => ({ default: { template: "<i />" } }));
vi.mock("@/components/spells/SpellEffectResolver.vue", () => ({ default: { template: "<i />" } }));

import PlayerInnateSpells from "./PlayerInnateSpells.vue";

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
});

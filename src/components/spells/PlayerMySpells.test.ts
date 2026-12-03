import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { damageRidersFor, type GrantedFeature } from "@/rules/features/characterFeatures";
import type { DamageRider } from "@/rules/features/mechanics.types";
import type { PartyMember } from "@/types/party.types";

vi.mock("@/composables/party/useMemberScores", async () => (await import("@/test/memberScoresFake")).memberScoresFake());

const mocks = vi.hoisted(() => ({ promptRoll: vi.fn(), sendRoll: vi.fn() }));
const entries = ref<Record<string, unknown>[]>([]);
const member = { id: "pm", str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10, proficiency_bonus: 3, spell_slots: [], level: 5 } as unknown as PartyMember;

vi.mock("@/composables/party/useCharacterSpells", () => ({
  useCharacterSpellsWithDetails: () => ({ data: entries, isLoading: ref(false) }),
  useRemoveCharacterSpellById: () => ({ mutate: vi.fn(), isPending: ref(false) }),
  useTogglePrepared: () => ({ mutate: vi.fn(), isPending: ref(false) }),
}));
vi.mock("@/composables/party/useParty", () => ({
  useParty: () => ({ data: ref([member]) }),
  useCastCharacterSpell: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
}));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendFlavorMessage: vi.fn().mockResolvedValue(undefined), sendRoll: mocks.sendRoll }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: mocks.promptRoll }) }));
vi.mock("@/composables/party/useConcentration", () => ({ useConcentration: () => ({ prepareConcentration: vi.fn() }) }));
vi.mock("@/composables/party/useRollsAtTheRoll", () => ({ useRollsAtTheRoll: () => vi.fn() }));
vi.mock("@/composables/spells/useSpellSlotWrite", () => ({ useSpellSlotWrite: () => ({ setSlotUsed: vi.fn() }) }));
vi.mock("@/composables/party/useSpellEffectOffer", () => ({ useSpellEffectOffer: () => ({ afterCast: vi.fn(), confirm: vi.fn(), dismiss: vi.fn(), dialog: ref({ open: false, spellName: "", candidates: [], busy: false }) }) }));
vi.mock("@/composables/party/useSpellReplacement", () => ({ useSpellReplacement: () => ({ candidate: ref(null), choose: vi.fn(), clear: vi.fn() }) }));
vi.mock("@/composables/party/useMetamagic", () => ({ useMetamagicOptions: () => ({ optionsByName: ref(new Map()) }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useRuleset: () => ({ ruleset: ref("2024") }) }));
vi.mock("@/composables/rules/useRitualPolicies", () => ({ useRitualStyles: () => ({ ritualStyleFor: () => "none" }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), info: vi.fn(), fromError: (e: unknown) => String(e) }) }));
vi.mock("@/composables/features/useFeatureUses", () => ({ useFeatureUses: () => ({ spend: vi.fn(), payable: () => true, pools: ref([]) }) }));
vi.mock("@/composables/features/useSpendFeatureSpellSlot", () => ({ useSpendFeatureSpellSlot: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/stores/ui/player", () => ({ usePlayerUiStore: () => ({ playerSpellOpenLevels: [0], togglePlayerSpellLevel: vi.fn() }) }));

import PlayerMySpells from "./PlayerMySpells.vue";

const potent: DamageRider = { label: "Potent Spellcasting", dice: { kind: "flat", add: [{ kind: "ability", ability: "int" }] }, applies_to: "cantrip", once_per_turn: false };
const granted = (...riders: DamageRider[]) => riders.map((rider, i) => ({ feature: { id: `f${i}`, name: rider.label }, mechanics: { riders: [rider] }, scalingValue: null, grant: { kind: "class", classLevel: 5 } }) as unknown as GrantedFeature);
const featuresOf = (...riders: DamageRider[]) => ({
  riders: (attack: Parameters<typeof damageRidersFor>[1]) => damageRidersFor(granted(...riders), attack, new Set()),
  pools: ref([]), levelsSpent: ref(5),
}) as unknown as CharacterFeatures;

const spellEntry = {
  id: "cs", spell_id: "srd_fire_bolt", source_type: "class", is_prepared: true, source_class_id: null,
  spell: { id: "srd_fire_bolt", name: "Fire Bolt", level: 0, school: "evocation", damage_rolls: [{ dice: "1d10", type: "fire" }], effects: [], healing_dice: null, attack_type: "ranged_spell", mechanics_reviewed: true },
};

function mountTab(features: CharacterFeatures | undefined) {
  entries.value = [spellEntry];
  return mount(PlayerMySpells, {
    props: {
      partyMemberId: "pm", casterType: "known", memberClass: "Wizard", memberName: "Sal", spellSlots: [],
      spellAttackBonus: 5, spellSaveDc: 13, viewMode: "prepared", memberLevel: 5, features,
    },
  });
}
const damageButton = (w: ReturnType<typeof mountTab>) => w.findAll("button").find((b) => b.text() === "Damage")!;

describe("PlayerMySpells damage riders (#1409)", () => {
  beforeEach(() => {
    mocks.promptRoll.mockReset().mockResolvedValue({ total: 7, modifier: 0, label: "x", breakdown: [], isCrit: false, isFumble: false });
    mocks.sendRoll.mockReset().mockResolvedValue(undefined);
  });

  // Bug caught: the Damage button rolled at once, so a cantrip rider was never offered on the Spells tab.
  it("shows the rider picker instead of rolling when the member holds a cantrip rider, and rolls with the tick", async () => {
    const w = mountTab(featuresOf(potent));
    await damageButton(w).trigger("click");
    await flushPromises();
    expect(mocks.promptRoll).not.toHaveBeenCalled();
    expect(w.text()).toContain("Potent Spellcasting +3");
    await w.get('input[type="checkbox"]').setValue(true);
    await w.findAll("button").find((b) => b.text() === "Roll damage")!.trigger("click");
    await flushPromises();
    expect(mocks.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 10: 2 }, modifier: 3, label: "Fire Bolt: 2d10 fire damage + Potent Spellcasting" }));
    expect(w.text()).not.toContain("Roll damage");
  });

  // Bug caught: the picker shown to everyone, taxing every cast with an extra click.
  it("rolls at once, as before, when the member holds no rider for the spell", async () => {
    const w = mountTab(featuresOf());
    await damageButton(w).trigger("click");
    await flushPromises();
    expect(mocks.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 10: 2 }, label: "Fire Bolt: 2d10 fire damage" }));
    expect(w.text()).not.toContain("Roll damage");
  });
});

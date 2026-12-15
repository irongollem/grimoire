import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import RunnerPcSpells from "./RunnerPcSpells.vue";
import SpellDamagePicker from "@/components/features/SpellDamagePicker.vue";
import SpellEffectResolver from "@/components/spells/SpellEffectResolver.vue";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import type { CharacterSpellEntry } from "@/types/spell.types";
import type { PartyMember } from "@/types/party.types";
import { underTestRun } from "@/test/testRunProvide";
import { createPinia, setActivePinia } from "pinia";
import { useLookupUiStore } from "@/stores/ui/lookup";

vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: () => ({ data: ref([]) }) }));
vi.mock("@/composables/party/useMemberScores", () => ({ useMemberScores: () => ({ castingOf: () => ({}) }) }));
const commitCast = vi.hoisted(() => vi.fn());
vi.mock("@/composables/party/useParty", () => ({ useCastCharacterSpell: () => ({ mutateAsync: commitCast }) }));
vi.mock("@/composables/party/useConcentration", () => ({ useConcentration: () => ({ prepareConcentration: vi.fn() }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendFlavorMessage: async () => {} }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
const afterCast = vi.hoisted(() => vi.fn());
vi.mock("@/composables/party/useSpellEffectOffer", () => ({
  useSpellEffectOffer: () => ({ afterCast, confirm: vi.fn(), dismiss: vi.fn(), dialog: ref({}) }),
}));

const member = { id: "m1", name: "Ayla", proficiency_bonus: 2, spell_slots: [] } as unknown as PartyMember;
const entry = (spell: Record<string, unknown>) => ({
  id: "cs1", source_type: "class", source_class_id: null, source_label: null, uses_per_day: null, uses_remaining: null, is_prepared: true,
  spell: { id: "s1", name: "Fire Bolt", level: 0, attack_type: "ranged_spell", damage_rolls: [{ dice: "1d10", type: "fire" }], higher_level_damage: null, effects: null, mechanics_reviewed: true, ...spell },
}) as unknown as CharacterSpellEntry;
const features = (riders: unknown[]) => ({ riders: vi.fn(() => riders) }) as unknown as CharacterFeatures;

function mountSpells(e: CharacterSpellEntry, f: CharacterFeatures) {
  return mount(RunnerPcSpells, {
    props: { member, spells: [e], casterType: "known", spellSaveDc: 13, spellAttackBonus: 5, features: f, senderName: "Ayla" },
    global: { stubs: { SpellDamagePicker: true, SpellEffectResolver: true, PutItOnDialog: true } },
  });
}

describe("RunnerPcSpells damage riders (#1409)", () => {
  // Bug caught: a cantrip's damage button rolling at once, so a rider the PC holds (Potent Spellcasting) is never offered.
  it("shows the rider picker instead of rolling when the member holds a cantrip rider", async () => {
    const w = mountSpells(entry({}), features([{ id: "r" }]));
    await w.find(".trait-dmg-btn").trigger("click");
    expect(w.emitted("roll-spell")).toBeUndefined();
    const picker = w.findComponent(SpellDamagePicker);
    expect(picker.props("spellLevel")).toBe(0);
    expect(picker.props("lines")).toEqual([{ dice: "1d10", type: "fire" }]);
    expect(picker.props("canCrit")).toBe(true);
    expect(picker.props("senderName")).toBe("Ayla");
  });

  // Bug caught: the picker rolling and posting its own damage but never telling the DM's last-roll banner, which kept showing the previous roll.
  it("tells the last-roll display about each damage the picker rolled, and closes the picker", async () => {
    const w = mountSpells(entry({}), features([{ id: "r" }]));
    await w.find(".trait-dmg-btn").trigger("click");
    const results = [{ total: 7, label: "Fire Bolt", modifier: 0, breakdown: [], isCrit: false, isFumble: false }, { total: 4, label: "Fire Bolt 2", modifier: 0, breakdown: [], isCrit: false, isFumble: false }];
    w.findComponent(SpellDamagePicker).vm.$emit("rolled", results);
    await w.vm.$nextTick();
    expect(w.emitted("damage-rolled")).toEqual(results.map((r) => [r]));
    expect(w.findComponent(SpellDamagePicker).exists()).toBe(false);
  });

  // Bug caught: the picker replacing the roll for everyone, so a PC with no rider can no longer roll damage.
  it("emits roll-spell as before when no rider is offered", async () => {
    const w = mountSpells(entry({}), features([]));
    await w.find(".trait-dmg-btn").trigger("click");
    expect(w.emitted("roll-spell")).toHaveLength(1);
    expect(w.findComponent(SpellDamagePicker).exists()).toBe(false);
  });

  // Bug caught: the rider lookup using a slot level instead of the spell's own, offering a cantrip rider on a levelled spell.
  it("asks for riders by the spell's own level", async () => {
    const f = features([]);
    const w = mountSpells(entry({ level: 3 }), f);
    await w.find(".trait-dmg-btn").trigger("click");
    expect(f.riders).toHaveBeenCalledWith(expect.objectContaining({ level: 3 }));
  });

  // Bug caught: a structured spell's resolver not receiving the member and features, so it never offers the rider.
  it("hands member and features to the resolver of a structured spell", () => {
    const f = features([]);
    const w = mountSpells(entry({ effects: [{}] }), f);
    const resolver = w.findComponent(SpellEffectResolver);
    expect(resolver.props("member")).toStrictEqual(member);
    expect(resolver.props("features")).toBe(f);
  });
});

describe("RunnerPcSpells casting in a test run (#1437)", () => {
  const caster = { ...member, spell_slots: [{ level: 1, max: 2, used: 0, pool: "spellcasting" }] } as unknown as PartyMember;

  // Bug caught: a rehearsed buff offered, and so put, on a real character.
  it.each([
    ["offers to put the spell on somebody", () => false, 1],
    ["offers nothing in a test run", () => true, 0],
  ])("a cast %s", async (_name, active, offers) => {
    afterCast.mockClear();
    const w = mount(RunnerPcSpells, {
      props: { member: caster, spells: [entry({ level: 1 })], casterType: "known", spellSaveDc: 13, spellAttackBonus: 5, features: features([]), senderName: "Ayla" },
      global: { stubs: { SpellDamagePicker: true, SpellEffectResolver: true, PutItOnDialog: true }, provide: underTestRun(active) },
    });
    await w.find(".spell-cast-btn").trigger("click");
    await flushPromises();
    expect(afterCast).toHaveBeenCalledTimes(offers);
  });
});

describe("RunnerPcSpells names (#1437)", () => {
  // Bug caught: reading what a spell does spending its slot, or leaving the fight for the spell's page.
  it("opens the spell in Look up from its name, casting nothing", async () => {
    setActivePinia(createPinia());
    const w = mountSpells(entry({}), features([]));
    await w.find("[data-testid=lookup-name]").trigger("click");
    await flushPromises();
    expect(useLookupUiStore().subject).toEqual({ kind: "spell", id: "s1", name: "Fire Bolt" });
    expect(commitCast).not.toHaveBeenCalled();
    expect(w.emitted()).not.toHaveProperty("roll-spell");
  });
});

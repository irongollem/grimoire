import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/composables/party/useMemberScores", async () => (await import("@/test/memberScoresFake")).memberScoresFake());
import { mount, flushPromises } from "@vue/test-utils";
import { ref } from "vue";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import SpellDamagePicker from "@/components/features/SpellDamagePicker.vue";
import { damageRidersFor, type GrantedFeature, type ResourcePool } from "@/rules/features/characterFeatures";
import type { DamageRider } from "@/rules/features/mechanics.types";
import type { PartyMember } from "@/types/party.types";

const potent: DamageRider = {
  label: "Potent Spellcasting", dice: { kind: "flat", add: [{ kind: "ability", ability: "int" }] }, applies_to: "cantrip", once_per_turn: false,
};
const amplified: DamageRider = {
  label: "Arcane Amplification", dice: { kind: "flat", add: [{ kind: "ability", ability: "int" }] }, applies_to: "spell", once_per_turn: false,
};
const radiant: DamageRider = {
  label: "Radiant Surge", dice: { kind: "fixed", expression: "4d6" }, applies_to: "spell", once_per_turn: false,
  cost: { kind: "uses", key: "channel", amount: 1 },
};

const granted = ref<GrantedFeature[]>([]);
const grant = (id: string, rider: DamageRider): GrantedFeature =>
  ({ feature: { id, name: rider.label }, mechanics: { riders: [rider] }, scalingValue: null, grant: { kind: "class", classLevel: 5 } }) as unknown as GrantedFeature;

const pools = ref<ResourcePool[]>([
  { key: "channel", label: "Channel", max: 2, recharge: "short", shortRestRegain: null, pool: true, sources: [] },
]);
const spend = vi.fn().mockResolvedValue(undefined);
const payable = vi.fn((_cost?: unknown) => true);
const promptRoll = vi.fn();
const sendRoll = vi.fn().mockResolvedValue(undefined);

// The real rider gate decides what a spell is offered; only the surrounding graph is faked.
const features = {
  riders: (attack: Parameters<typeof damageRidersFor>[1], slotLevel?: number) => damageRidersFor(granted.value, attack, new Set(), slotLevel),
  pools,
  levelsSpent: ref(5),
} as unknown as CharacterFeatures;
vi.mock("@/composables/features/useFeatureUses", () => ({
  useFeatureUses: () => ({ spend, payable: (cost: unknown) => payable(cost), pools }),
}));
vi.mock("@/composables/features/useSpendFeatureSpellSlot", () => ({ useSpendFeatureSpellSlot: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendRoll }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll }) }));
const toastError = vi.fn();
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: toastError, fromError: (_e: unknown, m: string) => m }) }));

const props = {
  features,
  member: { id: "pm", str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10, proficiency_bonus: 3, spell_slots: [] } as unknown as PartyMember,
  spellLevel: 0,
  lines: [{ dice: "1d10", type: "fire" }],
  label: "Fire Bolt",
};
const result = { total: 9, modifier: 0, label: "x", breakdown: [], isCrit: false, isFumble: false };
const rollBtn = (w: ReturnType<typeof mount>) => w.findAll("button").find(b => b.text().startsWith("Roll"))!;
const boxes = (w: ReturnType<typeof mount>) => w.findAll('input[type="checkbox"]');

describe("SpellDamagePicker", () => {
  beforeEach(() => {
    spend.mockClear(); toastError.mockClear(); promptRoll.mockReset(); sendRoll.mockClear();
    payable.mockReturnValue(true);
    promptRoll.mockResolvedValue(result);
    granted.value = [grant("evoker", potent)];
  });

  // Bug: no spell shape was ever built, so a cantrip rider was never offered.
  it("offers a cantrip rider for a level-0 spell and not for a level-1 spell", () => {
    expect(mount(SpellDamagePicker, { props }).text()).toContain("Potent Spellcasting +3");
    expect(mount(SpellDamagePicker, { props: { ...props, spellLevel: 1 } }).text()).not.toContain("Potent Spellcasting");
  });

  it("offers a spell rider for a cantrip too, since a cantrip is a spell of level 0", () => {
    granted.value = [grant("amp", amplified)];
    expect(mount(SpellDamagePicker, { props }).text()).toContain("Arcane Amplification");
  });

  // Bug: the rider rolled as its own prompt, or on every line, or was dropped.
  it("adds a ticked flat rider to the first line's roll and not the second", async () => {
    const w = mount(SpellDamagePicker, { props: { ...props, lines: [{ dice: "1d10", type: "fire" }, { dice: "2d6", type: "cold" }] } });
    await boxes(w)[0].setValue(true);
    await rollBtn(w).trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledTimes(2);
    expect(promptRoll.mock.calls[0][0]).toEqual(expect.objectContaining({ counts: { 10: 1 }, modifier: 3, label: "Fire Bolt: 1d10 fire damage + Potent Spellcasting" }));
    expect(promptRoll.mock.calls[1][0]).toEqual(expect.objectContaining({ counts: { 6: 2 }, modifier: 0 }));
    expect(w.emitted("rolled")![0][0]).toHaveLength(2);
  });

  // Bug: assembleDamage dropping a base's own flat bonus, so "1d8+3" lost its +3.
  it("keeps a flat bonus written inside the first line", async () => {
    const w = mount(SpellDamagePicker, { props: { ...props, lines: [{ dice: "1d8+3" }] } });
    await boxes(w)[0].setValue(true);
    await rollBtn(w).trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 8: 1 }, modifier: 6 }));
  });

  // Bug: a rider paid for before the dice were thrown, or paid for after a cancelled prompt.
  it("spends a rider's use only after the roll, and nothing when the prompt is cancelled", async () => {
    granted.value = [grant("holy", radiant)];
    let spentAtRoll = true;
    promptRoll.mockImplementation(async () => { spentAtRoll = spend.mock.calls.length > 0; return result; });
    const w = mount(SpellDamagePicker, { props: { ...props, spellLevel: 3 } });
    await boxes(w)[0].setValue(true);
    await rollBtn(w).trigger("click");
    await flushPromises();
    expect(spentAtRoll).toBe(false);
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 10: 1, 6: 4 } }));
    expect(spend).toHaveBeenCalledWith({ key: "channel", amount: 1 });

    spend.mockClear();
    promptRoll.mockReset();
    promptRoll.mockResolvedValue(null);
    const cancelled = mount(SpellDamagePicker, { props: { ...props, spellLevel: 3 } });
    await boxes(cancelled)[0].setValue(true);
    await rollBtn(cancelled).trigger("click");
    await flushPromises();
    expect(spend).not.toHaveBeenCalled();
    expect(cancelled.emitted("rolled")).toBeUndefined();
  });

  // Bug: a cancel on the second line still paid, or still reported a roll.
  it("spends nothing when a later line's prompt is cancelled", async () => {
    granted.value = [grant("holy", radiant)];
    promptRoll.mockResolvedValueOnce(result).mockResolvedValueOnce(null);
    const w = mount(SpellDamagePicker, { props: { ...props, spellLevel: 3, lines: [{ dice: "1d10" }, { dice: "2d6" }] } });
    await boxes(w)[0].setValue(true);
    await rollBtn(w).trigger("click");
    await flushPromises();
    expect(spend).not.toHaveBeenCalled();
    expect(w.emitted("rolled")).toBeUndefined();
  });

  // Bug: two riders that each fit the pool but not together both rolled, and the second spend failed after the dice were thrown.
  it("refuses before rolling when the pool cannot cover every ticked rider together", async () => {
    granted.value = [grant("a", radiant), grant("b", { ...radiant, label: "Second Surge" })];
    payable.mockImplementation((cost: unknown) => (cost as { amount: number }).amount <= 1);
    const w = mount(SpellDamagePicker, { props: { ...props, spellLevel: 3 } });
    for (const box of boxes(w)) await box.setValue(true);
    await rollBtn(w).trigger("click");
    await flushPromises();
    expect(toastError).toHaveBeenCalledWith("Not enough Channel left for those extras.");
    expect(promptRoll).not.toHaveBeenCalled();
    expect(spend).not.toHaveBeenCalled();
  });

  // Bug: the Critical box shown on a save spell, which has no attack roll to crit.
  it("shows the Critical hit checkbox only for an attack-roll spell", () => {
    granted.value = [];
    expect(mount(SpellDamagePicker, { props }).text()).not.toContain("Critical hit");
    expect(mount(SpellDamagePicker, { props: { ...props, canCrit: true } }).text()).toContain("Critical hit");
  });

  // Bug: a critical hit doubling only the first line, or a hidden crit flag doubling a save spell.
  it("doubles the dice of every line on a critical hit, and ignores a default critical when the spell cannot crit", async () => {
    granted.value = [];
    const lines = [{ dice: "1d10" }, { dice: "2d6" }];
    const w = mount(SpellDamagePicker, { props: { ...props, lines, canCrit: true, defaultCritical: true } });
    await rollBtn(w).trigger("click");
    await flushPromises();
    expect(promptRoll.mock.calls[0][0]).toEqual(expect.objectContaining({ counts: { 10: 2 }, label: "Fire Bolt: 1d10 damage (Critical)" }));
    expect(promptRoll.mock.calls[1][0]).toEqual(expect.objectContaining({ counts: { 6: 4 } }));
    promptRoll.mockClear();
    const save = mount(SpellDamagePicker, { props: { ...props, lines, defaultCritical: true } });
    await rollBtn(save).trigger("click");
    await flushPromises();
    expect(promptRoll.mock.calls[0][0]).toEqual(expect.objectContaining({ counts: { 10: 1 } }));
  });
});

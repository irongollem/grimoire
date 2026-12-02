import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/composables/party/useMemberScores", async () => (await import("@/test/memberScoresFake")).memberScoresFake());
import { mount, flushPromises } from "@vue/test-utils";
import { ref } from "vue";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import DamageRiderPicker from "@/components/features/DamageRiderPicker.vue";
import type { GrantedFeature, OfferedRider, ResourcePool } from "@/rules/features/characterFeatures";
import { riderDice } from "@/rules/features/resolve";
import type { DamageRider } from "@/rules/features/mechanics.types";
import type { PartyMember } from "@/types/party.types";
import type { WeaponExtraDamage } from "@/types/itemRules.types";

const sneak: DamageRider = {
  label: "Sneak Attack", dice: { kind: "scaling" }, applies_to: "finesse_or_ranged", once_per_turn: true,
};
const rage: DamageRider = {
  label: "Rage", dice: { kind: "scaling" }, applies_to: "melee_strength", once_per_turn: false, requires_toggle: "rage",
};
const smite: DamageRider = {
  label: "Divine Smite", dice: { kind: "slot", base: "2d8", base_level: 1, per_level: "1d8", max_dice: 5 },
  applies_to: "melee_strength", once_per_turn: false, cost: { kind: "spell_slot" },
};
const stunning: DamageRider = {
  label: "Ki Burst", dice: { kind: "fixed", expression: "1d4" }, applies_to: "weapon", once_per_turn: false,
  cost: { kind: "uses", key: "ki", amount: 1 },
};

const offered = ref<OfferedRider[]>([]);
const pools = ref<ResourcePool[]>([
  { key: "ki", label: "Ki", max: 5, recharge: "short", shortRestRegain: null, pool: true, sources: [] },
]);
const granted = ref<GrantedFeature[]>([]);
const spendSlot = vi.fn().mockResolvedValue(undefined);
const sendRoll = vi.fn().mockResolvedValue(undefined);
const spend = vi.fn().mockResolvedValue(undefined);
const payable = vi.fn((_cost?: unknown) => true);
const promptRoll = vi.fn();

// The picker takes the member's features as a prop (the parent builds them once).
const features = {
  // Like the real one: a slot rider's dice follow the slot level asked for.
  riders: (_attack: unknown, slotLevel?: number) =>
    offered.value.map(o => ({ ...o, dice: o.rider.dice.kind === "slot" ? riderDice(o.rider, { scalingValue: null, slotLevel }) : o.dice })),
  pools,
  granted,
} as unknown as CharacterFeatures;
vi.mock("@/composables/features/useFeatureUses", () => ({
  useFeatureUses: () => ({ spend, payable: (cost: unknown) => payable(cost), pools }),
}));
vi.mock("@/composables/features/useSpendFeatureSpellSlot", () => ({ useSpendFeatureSpellSlot: () => ({ mutateAsync: spendSlot }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendRoll }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll }) }));
const toastError = vi.fn();
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ error: toastError, fromError: (_e: unknown, m: string) => m }),
}));

const props = {
  features,
  member: {
    id: "pm", str: 16, dex: 14,
    spell_slots: [
      { level: 1, max: 4, used: 4, pool: "spellcasting", recovery: "long" },
      { level: 2, max: 3, used: 2, pool: "spellcasting", recovery: "long" },
      { level: 3, max: 2, used: 0, pool: "spellcasting", recovery: "long" },
      { level: 4, max: 1, used: 0, pool: "temporary", recovery: "long" },
      { level: 2, max: 2, used: 0, pool: "pact", recovery: "short" },
    ],
  } as unknown as PartyMember,
  attack: { kind: "weapon", melee: true, finesse: true, ranged: false, usesStrength: false, hands: 1, otherWeapon: false } as const,
  base: "1d8",
  modifier: 3,
  label: "Rapier · Damage (piercing)",
};

describe("DamageRiderPicker", () => {
  beforeEach(() => {
    spend.mockClear(); spendSlot.mockClear(); sendRoll.mockClear(); toastError.mockClear(); promptRoll.mockReset();
    payable.mockReturnValue(true);
    promptRoll.mockResolvedValue({ total: 20, modifier: 3, label: "x", breakdown: [], isCrit: false, isFumble: false });
    offered.value = [{ featureId: "rogue", rider: sneak, dice: "3d6", classLevel: 5 }];
  });

  it("lists the offered riders with their dice and a once-per-turn hint", () => {
    const w = mount(DamageRiderPicker, { props });
    expect(w.text()).toContain("Sneak Attack 3d6");
    expect(w.text()).toContain("Once per turn");
  });

  it("rolls the weapon alone as damage when nothing is ticked", async () => {
    const w = mount(DamageRiderPicker, { props });
    await w.findAll("button").find(b => b.text().startsWith("Roll"))!.trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 8: 1 }, modifier: 3, isDamage: true }));
    expect(w.emitted("rolled")).toHaveLength(1);
  });

  it("adds a ticked rider and doubles every die on a critical hit", async () => {
    const w = mount(DamageRiderPicker, { props: { ...props, defaultCritical: true } });
    await w.findAll('input[type="checkbox"]')[0].setValue(true);
    await w.findAll("button").find(b => b.text().startsWith("Roll"))!.trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 8: 2, 6: 6 }, modifier: 3, isDamage: true }));
  });

  it("starts a toggle rider such as Rage ticked and adds its flat bonus to the modifier", async () => {
    offered.value = [{ featureId: "barb", rider: rage, dice: "+2", classLevel: 5 }];
    const w = mount(DamageRiderPicker, { props });
    expect((w.get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(true);
    await w.findAll("button").find(b => b.text().startsWith("Roll"))!.trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 8: 1 }, modifier: 5 }));
  });

  // RULE Dueling (SRD 5.1): the +2 applies whenever its conditions hold, and `auto` says it applies by itself. Bug caught: Dueling offered unticked, so
  // the player who forgot to tick it lost 2 damage a hit. The player may still clear it; one that waits on the table (once per turn, a target type) stays unticked.
  it("starts an auto rider with no condition of the table's ticked, and lets it be cleared", async () => {
    const dueling: DamageRider = { label: "Dueling", dice: { kind: "fixed", expression: "2" }, applies_to: "one_handed_alone", once_per_turn: false, auto: true };
    offered.value = [{ featureId: "duel", rider: dueling, dice: "2", classLevel: 1 }];
    const w = mount(DamageRiderPicker, { props });
    expect((w.get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(true);
    await w.findAll("button").find(b => b.text().startsWith("Roll"))!.trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modifier: 5 }));
    await w.get('input[type="checkbox"]').setValue(false);
    expect((w.get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(false);
    for (const waits of [{ once_per_turn: true }, { against: ["fiend"] }, { needs: "advantage_or_adjacent_ally" as const }, { with: "Other" }, { cost: { kind: "spell_slot" as const } }]) {
      offered.value = [{ featureId: "x", rider: { ...dueling, ...waits }, dice: "2", classLevel: 1 }];
      expect((mount(DamageRiderPicker, { props }).get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(false);
    }
  });

  // RULE Great Weapon Fighting (SRD 5.1): the weapon's dice of a two-handed attack are rerolled when low. Bug caught: the held style never reaching the roll, so a Great Weapon Fighter
  // rolled its 1s as 1s; or reaching a one-handed swing.
  it("rolls under the dice rules of the held features, for the attack's grip only", async () => {
    granted.value = [{ feature: { id: "gwf", name: "Great Weapon Fighting" }, mechanics: { weapon_dice: [{ applies_to: "melee_two_hands", which: "weapon", reroll_up_to: 2 }] } } as unknown as GrantedFeature];
    offered.value = [];
    const twoHands = { ...props.attack, hands: 2 } as const;
    const w = mount(DamageRiderPicker, { props: { ...props, attack: twoHands, base: "2d6", defaultCritical: true } });
    await w.findAll("button").find(b => b.text().startsWith("Roll"))!.trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 6: 4 }, dieRules: [{ sides: 6, count: 4, rerollUpTo: 2 }], reasons: [expect.stringContaining("Reroll")] }));
    promptRoll.mockClear();
    const oneHand = mount(DamageRiderPicker, { props: { ...props, base: "2d6" } });
    await oneHand.findAll("button").find(b => b.text().startsWith("Roll"))!.trigger("click");
    await flushPromises();
    expect(promptRoll.mock.calls[0][0]).not.toHaveProperty("dieRules");
    granted.value = [];
  });

  it("spends a rider's use after the roll is made", async () => {
    offered.value = [{ featureId: "monk", rider: stunning, dice: "1d4", classLevel: 5 }];
    const w = mount(DamageRiderPicker, { props });
    await w.findAll('input[type="checkbox"]')[0].setValue(true);
    await w.findAll("button").find(b => b.text().startsWith("Roll"))!.trigger("click");
    await flushPromises();
    expect(spend).toHaveBeenCalledWith({ key: "ki", amount: 1 });
  });

  it("spends nothing when the dice prompt is cancelled", async () => {
    promptRoll.mockResolvedValue(null);
    offered.value = [{ featureId: "monk", rider: stunning, dice: "1d4", classLevel: 5 }];
    const w = mount(DamageRiderPicker, { props });
    await w.findAll('input[type="checkbox"]')[0].setValue(true);
    await w.findAll("button").find(b => b.text().startsWith("Roll"))!.trigger("click");
    await flushPromises();
    expect(spend).not.toHaveBeenCalled();
    expect(w.emitted("rolled")).toBeUndefined();
  });

  it("refuses a rider it cannot pay for", () => {
    payable.mockReturnValue(false);
    offered.value = [{ featureId: "monk", rider: stunning, dice: "1d4", classLevel: 5 }];
    const w = mount(DamageRiderPicker, { props });
    expect(w.text()).toContain("No Ki left");
    expect((w.get('input[type="checkbox"]').element as HTMLInputElement).disabled).toBe(true);
  });

  const rollBtn = (w: ReturnType<typeof mount>) => w.findAll("button").find(b => b.text().startsWith("Roll"))!;
  const kiBurst = (featureId: string): OfferedRider => ({ featureId, rider: { ...stunning, label: `Ki Burst ${featureId}` }, dice: "1d4", classLevel: 5 });

  it("rolls once however fast the button is pressed", async () => {
    let finish: (v: unknown) => void = () => undefined;
    promptRoll.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const w = mount(DamageRiderPicker, { props });
    const button = rollBtn(w);
    await button.trigger("click");
    await button.trigger("click");
    expect(promptRoll).toHaveBeenCalledTimes(1);
    finish({ total: 9, modifier: 3, label: "x", breakdown: [], isCrit: false, isFumble: false });
    await flushPromises();
    expect(w.emitted("rolled")).toHaveLength(1);
  });

  it("adds up what two ticked riders take from one pool, and refuses when the pool cannot cover both", async () => {
    offered.value = [kiBurst("a"), kiBurst("b")];
    // One ki left: each rider alone is payable, both together are not.
    payable.mockImplementation((cost: unknown) => (cost as { amount: number }).amount <= 1);
    const w = mount(DamageRiderPicker, { props });
    for (const box of w.findAll('input[type="checkbox"]')) await box.setValue(true);
    await rollBtn(w).trigger("click");
    await flushPromises();
    expect(toastError).toHaveBeenCalledWith("Not enough Ki left for those extras.");
    expect(promptRoll).not.toHaveBeenCalled();
    expect(spend).not.toHaveBeenCalled();
  });

  it("spends the summed cost in one go when the pool can cover two riders", async () => {
    offered.value = [kiBurst("a"), kiBurst("b")];
    const w = mount(DamageRiderPicker, { props });
    for (const box of w.findAll('input[type="checkbox"]')) await box.setValue(true);
    await rollBtn(w).trigger("click");
    await flushPromises();
    expect(spend).toHaveBeenCalledTimes(1);
    expect(spend).toHaveBeenCalledWith({ key: "ki", amount: 2 });
  });

  it("marks a critical hit in the roll's label", async () => {
    const w = mount(DamageRiderPicker, { props: { ...props, defaultCritical: true } });
    await rollBtn(w).trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ label: "Rapier · Damage (piercing) (Critical)" }));
    promptRoll.mockClear();
    const plain = mount(DamageRiderPicker, { props });
    await rollBtn(plain).trigger("click");
    await flushPromises();
    expect(promptRoll.mock.calls[0][0].label).not.toContain("Critical");
  });

  it("follows a critical hit that is registered after the picker opened", async () => {
    const w = mount(DamageRiderPicker, { props: { ...props, defaultCritical: false } });
    await w.setProps({ defaultCritical: true });
    await rollBtn(w).trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 8: 2 } }));
  });

  it("keeps a roll out of the chat when asked to be silent", async () => {
    offered.value = [];
    const w = mount(DamageRiderPicker, { props: { ...props, attack: { kind: "unarmed" } as const, base: undefined, modifier: undefined, silent: true } });
    await rollBtn(w).trigger("click");
    await flushPromises();
    expect(sendRoll).not.toHaveBeenCalled();
    expect(w.emitted("rolled")).toHaveLength(1);
  });

  describe("a flat rider", () => {
    const aura: DamageRider = {
      label: "Aura of Loathing", dice: { kind: "flat", add: [{ kind: "ability", ability: "cha" }], min: 1 },
      applies_to: "weapon", once_per_turn: false,
    };
    const rollButton = (w: ReturnType<typeof mount>) => w.findAll("button").find(b => b.text().startsWith("Roll"))!;

    it("adds the character's modifier as a flat bonus, never doubled on a critical hit", async () => {
      offered.value = [{ featureId: "pal", rider: aura, dice: null, classLevel: 5 }];
      const w = mount(DamageRiderPicker, { props: { ...props, defaultCritical: true, member: { ...props.member, cha: 18 } } });
      expect(w.text()).toContain("Aura of Loathing +4");
      await w.findAll('input[type="checkbox"]')[0].setValue(true);
      await rollButton(w).trigger("click");
      await flushPromises();
      expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 8: 2 }, modifier: 7 }));
    });

    it("adds nothing for a flat value of 0, so the roll is not blocked by a '+0' expression", async () => {
      const zero: DamageRider = { ...aura, dice: { kind: "flat", add: [{ kind: "ability", ability: "cha" }] } };
      offered.value = [{ featureId: "pal", rider: zero, dice: null, classLevel: 5 }];
      const w = mount(DamageRiderPicker, { props: { ...props, member: { ...props.member, cha: 10 } } });
      await w.findAll('input[type="checkbox"]')[0].setValue(true);
      await rollButton(w).trigger("click");
      await flushPromises();
      expect(toastError).not.toHaveBeenCalled();
      expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 8: 1 }, modifier: 3 }));
    });

    it("subtracts a negative modifier instead of writing it as a bonus", async () => {
      const open: DamageRider = { ...aura, dice: { kind: "flat", add: [{ kind: "ability", ability: "cha" }] } };
      offered.value = [{ featureId: "pal", rider: open, dice: null, classLevel: 5 }];
      const w = mount(DamageRiderPicker, { props: { ...props, member: { ...props.member, cha: 6 } } });
      expect(w.text()).toContain("Aura of Loathing -2");
      await w.findAll('input[type="checkbox"]')[0].setValue(true);
      await rollButton(w).trigger("click");
      await flushPromises();
      // Rapier +3 and the aura -2.
      expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modifier: 1 }));
    });

    it("floors the bonus at its minimum", async () => {
      offered.value = [{ featureId: "pal", rider: aura, dice: null, classLevel: 5 }];
      const w = mount(DamageRiderPicker, { props: { ...props, member: { ...props.member, cha: 8 } } });
      expect(w.text()).toContain("Aura of Loathing +1");
    });
  });

  describe("a spell-slot rider", () => {
    beforeEach(() => { offered.value = [{ featureId: "pal", rider: smite, dice: null, classLevel: 5 }]; });

    async function tick(w: ReturnType<typeof mount>) {
      await w.findAll('input[type="checkbox"]')[0].setValue(true);
    }
    const rollButton = (w: ReturnType<typeof mount>) => w.findAll("button").find(b => b.text().startsWith("Roll"))!;

    it("lists only slots with a use left, from both pools, never temporary ones", async () => {
      const w = mount(DamageRiderPicker, { props });
      await tick(w);
      const options = w.findAll("option").map(o => o.text());
      expect(options).toEqual(["Level 2 (1 left)", "Level 2 (2 left), Pact Magic", "Level 3 (2 left)"]);
    });

    it("rolls the dice of the chosen slot level and spends that slot after the roll", async () => {
      const w = mount(DamageRiderPicker, { props });
      await tick(w);
      await w.get("select").setValue("spellcasting:3");
      await rollButton(w).trigger("click");
      await flushPromises();
      // 2014 Smite at 3rd level: 2d8 + 1d8 x 2 = 4d8, next to the rapier's 1d8.
      expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 8: 5 } }));
      expect(spendSlot).toHaveBeenCalledWith({ partyMemberId: "pm", slotLevel: 3, pool: "spellcasting" });
    });

    it("spends a Pact Magic slot with its own pool", async () => {
      const w = mount(DamageRiderPicker, { props });
      await tick(w);
      await w.get("select").setValue("pact:2");
      await rollButton(w).trigger("click");
      await flushPromises();
      expect(spendSlot).toHaveBeenCalledWith({ partyMemberId: "pm", slotLevel: 2, pool: "pact" });
    });

    it("spends nothing when the dice prompt is cancelled", async () => {
      promptRoll.mockResolvedValue(null);
      const w = mount(DamageRiderPicker, { props });
      await tick(w);
      await rollButton(w).trigger("click");
      await flushPromises();
      expect(spendSlot).not.toHaveBeenCalled();
    });

    it("is not offered when no slot is left", () => {
      const w = mount(DamageRiderPicker, { props: { ...props, member: { ...props.member, spell_slots: [{ level: 1, max: 1, used: 1, pool: "spellcasting", recovery: "long" }] } } });
      expect(w.text()).toContain("No spell slots left.");
      expect((w.get('input[type="checkbox"]').element as HTMLInputElement).disabled).toBe(true);
    });
  });

  describe("an Unarmed Strike", () => {
    const unarmed = { ...props, attack: { kind: "unarmed" } as const, base: undefined, modifier: undefined };
    const rollButton = (w: ReturnType<typeof mount>) => w.findAll("button").find(b => b.text().startsWith("Roll"))!;
    beforeEach(() => { offered.value = []; granted.value = []; });

    it("rolls 1 + Strength with no dice and posts it to the chat", async () => {
      const w = mount(DamageRiderPicker, { props: unarmed });
      await rollButton(w).trigger("click");
      await flushPromises();
      expect(promptRoll).not.toHaveBeenCalled();
      expect(sendRoll).toHaveBeenCalledWith(expect.objectContaining({ total: 4, isDamage: true }), null, undefined);
      expect(w.emitted("rolled")).toHaveLength(1);
    });

    it("uses a Monk's Martial Arts die with the better of Strength and Dexterity", async () => {
      granted.value = [{ mechanics: { scaling: { label: "Martial Arts Die", values: {}, use: "unarmed_die" } }, scalingValue: "d6" } as unknown as GrantedFeature];
      const w = mount(DamageRiderPicker, { props: unarmed });
      await rollButton(w).trigger("click");
      await flushPromises();
      expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 6: 1 }, modifier: 3 }));
    });
  });

  describe("a weapon's extra damage", () => {
    const flames: WeaponExtraDamage = { label: "Flames", dice: "2d6", type: "fire" };
    const slaying: WeaponExtraDamage = { label: "Dragon slaying", dice: "3d6", against: ["dragon"] };
    const vicious: WeaponExtraDamage = { label: "Vicious", dice: "7", on: "natural_20" };
    const command: WeaponExtraDamage = { label: "Burning", dice: "1d6", type: "fire", choice: true };
    const rollButton = (w: ReturnType<typeof mount>) => w.findAll("button").find(b => b.text().startsWith("Roll"))!;
    const boxes = (w: ReturnType<typeof mount>) => w.findAll('input[type="checkbox"]').map(b => (b.element as HTMLInputElement).checked);
    beforeEach(() => { offered.value = []; });

    // Bug: an extra the weapon always adds is left for the player to remember, so a +1d6 weapon rolls as a plain one.
    it("starts an always-on extra ticked and rolls it with the weapon, doubling its dice on a critical hit", async () => {
      const w = mount(DamageRiderPicker, { props: { ...props, extra: [flames], defaultCritical: true } });
      expect(w.text()).toContain("Flames 2d6 fire");
      expect(boxes(w)).toEqual([true, true]);
      await rollButton(w).trigger("click");
      await flushPromises();
      expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 8: 2, 6: 4 }, label: "Rapier · Damage (piercing) + Flames (Critical)" }));
    });

    // Bug: a limited extra added itself against any creature, since the sheet cannot know the target.
    it("offers an extra against one kind of creature unticked, saying which", () => {
      const w = mount(DamageRiderPicker, { props: { ...props, extra: [slaying] } });
      expect(boxes(w)).toEqual([false, false]);
      expect(w.text()).toContain("Only against dragons");
    });

    // Bug: an extra that spares a kind of creature (Sword of Life Stealing) added itself against that kind, with no word of it.
    it("offers an extra that spares a kind of creature unticked, saying which", () => {
      const w = mount(DamageRiderPicker, { props: { ...props, natural20: true, extra: [{ label: "Life stealing", dice: "3d6", type: "necrotic", on: "natural_20", not_against: ["undead"] }] } });
      expect(boxes(w)).toEqual([false, false]);
      expect(w.text()).toContain("Not against undead");
    });

    // Bug: a weapon's switched-on extra (a command word) fired without the wielder saying so.
    it("offers a choice extra unticked", () => {
      const w = mount(DamageRiderPicker, { props: { ...props, extra: [command] } });
      expect(boxes(w)).toEqual([false, false]);
    });

    // Bug: a natural 20 extra ticked on a roll that was not a 20 (or never ticked on one that was).
    it("ticks a natural 20 extra only when the last d20 fell on 20, and adds a plain number once, never doubled", async () => {
      const off = mount(DamageRiderPicker, { props: { ...props, extra: [vicious], natural20: false } });
      expect(boxes(off)).toEqual([false, false]);
      const w = mount(DamageRiderPicker, { props: { ...props, extra: [vicious], natural20: true, defaultCritical: true } });
      expect(boxes(w)).toEqual([true, true]);
      await rollButton(w).trigger("click");
      await flushPromises();
      expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 8: 2 }, modifier: 10 }));
    });

    // Bug: ticking an extra also toggled a rider (shared ids).
    it("keeps the extras' ticks apart from the riders'", async () => {
      offered.value = [{ featureId: "rogue", rider: sneak, dice: "3d6", classLevel: 5 }];
      const w = mount(DamageRiderPicker, { props: { ...props, extra: [command] } });
      await w.findAll('input[type="checkbox"]')[1].setValue(true);
      expect(boxes(w)).toEqual([false, true, false]);
    });
  });
});

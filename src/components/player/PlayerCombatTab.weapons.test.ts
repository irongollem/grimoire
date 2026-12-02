import { flushPromises, mount } from "@vue/test-utils";
import { type Directive, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayerCombatTab from "./PlayerCombatTab.vue";
import DamageRiderPicker from "@/components/features/DamageRiderPicker.vue";
import type { PartyMember } from "@/types/party.types";
import { testRolls } from "@/test/characterRolls";

const promptRoll = vi.fn();
const inventory = ref<unknown[]>([]);
const stored = ref<unknown[]>([]);
const throwWeapon = vi.fn();

vi.mock("@/composables/features/useCharacterFeatures", () => ({ useCharacterFeatures: () => ({ granted: { value: [] } }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendRoll: vi.fn().mockResolvedValue(undefined) }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/items/usePartyInventory", () => ({
  usePartyInventory: () => ({ data: inventory }),
  useUpdateInventoryItem: () => ({ mutate: vi.fn() }),
  useRemoveInventoryItem: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/composables/items/useItems", () => ({ usePlayerItemProjection: () => ({ data: ref(null) }) }));
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({ wornGearFor: () => [] }) }));
vi.mock("@/composables/items/useStoredItemRefs", () => ({ useStoredItemRefs: () => ({ items: stored }) }));
vi.mock("@/composables/encounters/useThrownWeapon", () => ({ useThrownWeapon: () => ({ throwWeapon }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useRuleset: () => ({ is2024: ref(false) }) }));
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: vi.fn() }) }));

// The real directive wires long-press and right-click; a click is all this test needs.
const rollMode: Directive = {
  mounted(el, binding) {
    el.addEventListener("click", () => {
      const handler = typeof binding.value === "function" ? binding.value : binding.value.on;
      handler(null, new Event("click"));
    });
  },
};

// STR 16 (+3), DEX 14 (+2), proficiency +2.
const member = { id: "m1", name: "Wren", str: 16, dex: 14, con: 10, int: 10, wis: 10, cha: 10, proficiency_bonus: 2, conditions: [], weapon_masteries: [], spell_slots: [] } as unknown as PartyMember;

function row(over: Record<string, unknown>) {
  return { id: "w1", name: "Weapon", quantity: 1, carried_by: "m1", location: "equipped", slot: "main_hand", is_equipped: true, is_container: false, container_id: null, is_identified: true, is_attuned: false, item_id: null, library_item_id: null, current_charges: null, ...over };
}
function item(over: Record<string, unknown>) {
  return { item_type: "weapon", subtype: null, tags: [], properties: [], requires_attunement: false, mechanics: {}, charges: null, damage_rolls: [{ dice: "1d8", type: "slashing" }], ...over };
}
const sword = (weapon: Record<string, unknown>, over: Record<string, unknown> = {}) => {
  inventory.value = [row({ item_id: "sword", name: "Sword", ...over })];
  stored.value = [item({ id: "sword", name: "Sword", mechanics: { weapon } })];
};
const bow = (arrow: Record<string, unknown>, bowMagic: Record<string, unknown> = {}) => {
  inventory.value = [
    row({ item_id: "bow", name: "Bow" }),
    row({ id: "q", item_id: "arrows", name: "Arrows", slot: null, location: "belt", is_equipped: false, quantity: 10 }),
  ];
  stored.value = [
    item({ id: "bow", name: "Bow", subtype: "shortbow", properties: ["ammunition"], damage_rolls: [{ dice: "1d6", type: "piercing" }], mechanics: { weapon: bowMagic } }),
    item({ id: "arrows", name: "Arrows", item_type: "ammunition", tags: ["arrow"], damage_rolls: null, mechanics: { weapon: arrow } }),
  ];
};

function mountTab(rolls = testRolls(member, { ruleset: "2014" })) {
  return mount(PlayerCombatTab, {
    props: { member, rolls },
    global: { directives: { "roll-mode": rollMode }, stubs: { PlayerLoadout: true, PlayerCustomAttacks: true, FeatureActionsCard: true, UnarmedDamageLabel: true, PlayerRollModeControl: true, DamageRiderPicker: true } },
  });
}
const button = (w: ReturnType<typeof mountTab>, text: string) => w.findAllComponents({ name: "AppButton" }).find((c) => c.text().includes(text))!;
const roll = (total: number, kept: number, isCrit = false) => ({ total, modifier: 0, label: "x", breakdown: [{ val: kept, dropped: false }], isCrit, isFumble: false });

describe("PlayerCombatTab weapon magic", () => {
  beforeEach(() => {
    promptRoll.mockReset();
    promptRoll.mockResolvedValue(roll(15, 12));
    throwWeapon.mockReset();
  });

  // Bug: a +1 sword showed and rolled as a plain one: the sheet's number, never the item's.
  it("adds the weapon's attack and damage bonus to its button, its roll and its damage panel", async () => {
    sword({ attack: 1, damage: 2 });
    const w = mountTab();
    expect(button(w, "Attack").text()).toContain("+6"); // +3 STR +2 PB +1
    expect(button(w, "1d8").text()).toContain("1d8+5");
    await button(w, "Attack").trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modifier: 6 }));
    await button(w, "1d8").trigger("click");
    expect(w.findComponent(DamageRiderPicker).props("modifier")).toBe(5);
  });

  // Bug: an unidentified or unattuned item gave its bonus before its bearer knew or earned it.
  it("gives nothing for an unidentified weapon, and only magical for one that needs attunement", () => {
    sword({ attack: 1, damage: 2 }, { is_identified: false });
    expect(button(mountTab(), "Attack").text()).toContain("+5");
    sword({ attack: 1, damage: 2 });
    stored.value = [item({ id: "sword", name: "Sword", requires_attunement: true, mechanics: { weapon: { attack: 1, damage: 2 } } })];
    expect(button(mountTab(), "Attack").text()).toContain("+5");
  });

  // Bug: a +1 arrow in the quiver added nothing to the shot, where the DM's runner counts it.
  it("adds the piece a bow will fire to the shot, and its critical range", async () => {
    bow({ attack: 1, damage: 1, crit_from: 19 });
    const w = mountTab();
    expect(button(w, "Attack").text()).toContain("+5"); // +2 DEX +2 PB +1
    await button(w, "Attack").trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modifier: 5, critFrom: 19 }));
  });

  // Bug: a thrown weapon took the magic of an arrow it never fires, or none of its own.
  it("throws with the weapon's own magic and range", async () => {
    inventory.value = [row({ item_id: "jav", name: "Javelin", quantity: 3 })];
    stored.value = [item({ id: "jav", name: "Javelin", properties: ["thrown"], mechanics: { weapon: { attack: 1, crit_from: 19 } } })];
    const w = mountTab();
    await button(w, "Throw").trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modifier: 6, critFrom: 19 }));
    expect(throwWeapon).toHaveBeenCalled();
  });

  // Bug: a Champion's 19 was no critical in the combat tab, because the range was never asked.
  it("rolls with the character's own range on a weapon attack, and not on an unarmed one", async () => {
    sword({});
    const champion = { feature: { id: "c", name: "Improved Critical" }, mechanics: { passive: [{ kind: "crit_range", from: 19, with: ["weapon"] }] } };
    const w = mountTab(testRolls(member, { ruleset: "2014", features: [champion] as never }));
    await button(w, "Attack").trigger("click");
    await flushPromises();
    expect(promptRoll.mock.calls[0][0].critFrom).toBe(19);
    promptRoll.mockClear();
    await w.findAllComponents({ name: "AppButton" }).filter((c) => c.text().includes("Attack")).at(-2)!.trigger("click"); // Unarmed Strike
    await flushPromises();
    expect(promptRoll.mock.calls[0][0].label).toBe("Unarmed Strike · Attack");
    expect(promptRoll.mock.calls[0][0].critFrom).toBe(20);
  });

  // Bug: the damage panel was told nothing of the weapon's extras or of a natural 20 (a 19 crit must not count as one).
  it("hands the damage panel the weapon's extras and whether the d20 fell on 20", async () => {
    const extra = [{ label: "Vicious", dice: "7", on: "natural_20" }];
    sword({ crit_from: 19, extra });
    const w = mountTab();
    promptRoll.mockResolvedValue(roll(22, 19, true));
    await button(w, "Attack").trigger("click");
    await flushPromises();
    await button(w, "1d8").trigger("click");
    expect(w.findComponent(DamageRiderPicker).props()).toMatchObject({ extra, natural20: false, defaultCritical: true });
    await button(w, "1d8").trigger("click"); // close
    promptRoll.mockResolvedValue(roll(25, 20, true));
    await button(w, "Attack").trigger("click");
    await flushPromises();
    await button(w, "1d8").trigger("click");
    expect(w.findComponent(DamageRiderPicker).props("natural20")).toBe(true);
  });

  // Bug: the damage of a shot was read after the last magic arrow left the quiver, so its +1 was lost between the two rolls.
  it("rolls the damage of a shot with the arrow it was made with, then forgets it", async () => {
    bow({ attack: 1, damage: 1 });
    const w = mountTab();
    await button(w, "Attack").trigger("click");
    await flushPromises();
    inventory.value = inventory.value.slice(0, 1);
    await button(w, "1d6").trigger("click");
    const picker = () => w.findComponent(DamageRiderPicker);
    expect(picker().props("modifier")).toBe(3); // +2 DEX +1
    picker().vm.$emit("rolled", { total: 5, modifier: 3, label: "x", breakdown: [], isCrit: false, isFumble: false });
    await flushPromises();
    await button(w, "1d6").trigger("click");
    expect(picker().props("modifier")).toBe(2);
  });

  // RULE versatile and Dueling (PHB 2014 "Weapons: Versatile"): a free other hand offers the two-handed grip as a line of its own, and its damage panel is told the grip.
  // Bug caught: the tab listing only the one-handed strike (it kept its own copy of the weapon rules), or opening the panel of one grip with the other's dice.
  it("lists a versatile weapon's two-handed grip as its own line, with its own dice and grip", async () => {
    inventory.value = [row({ item_id: "sword", name: "Sword" })];
    stored.value = [item({ id: "sword", name: "Sword", properties: ["versatile"], versatile_damage: "1d10", mechanics: {} })];
    const w = mountTab();
    expect(w.text()).toContain("Sword (two hands)");
    await button(w, "1d10").trigger("click");
    expect(w.findComponent(DamageRiderPicker).props()).toMatchObject({ base: "1d10", modifier: 3 });
    expect((w.findComponent(DamageRiderPicker).props("attack") as { hands: number }).hands).toBe(2);
    await button(w, "1d10").trigger("click"); // close
    await button(w, "1d8").trigger("click");
    expect((w.findComponent(DamageRiderPicker).props("attack") as { hands: number }).hands).toBe(1);
  });

  // RULE two-weapon fighting (PHB 2014): the off-hand attack is a bonus action. Bug caught: the tab never offering it, or without saying it takes the bonus action.
  it("lists the off-hand attack of two light weapons, as a bonus action", () => {
    inventory.value = [row({ id: "w1", item_id: "ss", name: "Shortsword" }), row({ id: "w2", item_id: "dg", name: "Dagger", slot: "off_hand" })];
    stored.value = [
      item({ id: "ss", name: "Shortsword", properties: ["finesse", "light"] }),
      item({ id: "dg", name: "Dagger", properties: ["finesse", "light"], damage_rolls: [{ dice: "1d4", type: "piercing" }] }),
    ];
    const w = mountTab();
    expect(w.text()).toContain("Dagger (off hand) · Bonus action");
  });

  // Bug caught: a custom-named item in a weapon hand losing its attack row when the tab moved onto the shared rows (it rolls as an improvised 1d4).
  it("keeps a custom-named weapon rolling as an improvised 1d4", async () => {
    inventory.value = [row({ id: "c1", item_id: null, name: "Table leg" })];
    stored.value = [];
    const w = mountTab();
    expect(w.text()).toContain("Custom");
    expect(button(w, "1d4").text()).toContain("1d4+3");
    await button(w, "Attack").trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modifier: 5 }));
  });

  // SRD 5.1 Archery: +2 to attack rolls with ranged weapons. Bug caught: the bonus dropped from a bow when the weapon's kind became a fact of the roll (it was offered, never applied),
  // or given to a thrown dagger, which is a melee weapon delivered at range.
  const archery = { feature: { id: "option:fighting_style:archery", name: "Archery" }, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "attack", weapon: "ranged", with: "weapon" }, add: [{ kind: "flat", value: 2 }] }] } };
  it("adds Archery to a bow's shot and not to a thrown dagger", async () => {
    bow({});
    const rolls = () => testRolls(member, { ruleset: "2014", features: [archery] as never });
    let w = mountTab(rolls());
    expect(button(w, "Attack").text()).toContain("+6"); // +2 DEX +2 PB +2 Archery
    await button(w, "Attack").trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modifier: 6 }));
    promptRoll.mockClear();
    inventory.value = [row({ item_id: "dg", name: "Dagger", quantity: 2 })];
    stored.value = [item({ id: "dg", name: "Dagger", properties: ["finesse", "light", "thrown"], damage_rolls: [{ dice: "1d4", type: "piercing" }] })];
    w = mountTab(rolls());
    await button(w, "Throw").trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modifier: 5 })); // +3 STR +2 PB, no Archery
    expect(button(w, "Throw").text()).toContain("+5");
  });
});

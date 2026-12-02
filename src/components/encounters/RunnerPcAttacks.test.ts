import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RunnerPcAttackRow from "./RunnerPcAttackRow.vue";
import RunnerPcAttacks from "./RunnerPcAttacks.vue";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import type { PartyMember } from "@/types/party.types";
import type { RunnerD20Ask } from "@/composables/encounters/runnerD20";
import DamageRiderPicker from "@/components/features/DamageRiderPicker.vue";

const inventory = ref<unknown[]>([]);
const storedItems = ref<unknown[]>([]);
const consumeWeaponCharge = vi.fn();
const throwWeapon = vi.fn();
vi.mock("@/composables/items/usePartyInventory", () => ({ usePartyInventory: () => ({ data: inventory }) }));
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({ wornGearFor: () => [] }) }));
vi.mock("@/composables/items/useStoredItemRefs", () => ({ useStoredItemRefs: () => ({ items: storedItems }) }));
vi.mock("@/composables/encounters/useAmmoConsumption", () => ({
  useAmmoConsumption: () => ({
    availableAmmoFor: vi.fn(), ammoRemainingCount: vi.fn(), consumeAmmo: vi.fn(), weaponMaxCharges: vi.fn(() => 5),
    weaponSelfChargesRemaining: vi.fn(() => 3), consumeWeaponCharge,
  }),
}));
vi.mock("@/composables/encounters/useThrownWeapon", () => ({ useThrownWeapon: () => ({ throwWeapon }) }));
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: vi.fn() }) }));

function mountAttacks(customAttacks: unknown[]) {
  const member = { id: "m1", name: "Tamsin", conditions: [], custom_attacks: customAttacks } as unknown as PartyMember;
  return mount(RunnerPcAttacks, {
    props: { member, features: { granted: { value: [] } } as unknown as CharacterFeatures, profBonus: 2, abilityMod: () => 0 },
    global: { stubs: { DamageRiderPicker: true } },
  });
}

describe("RunnerPcAttacks custom attacks", () => {
  // A save-based custom attack stores no bonus; rolling it as +0 would post a to-hit roll that was never meant to exist.
  it("never rolls a custom attack with no to-hit bonus as +0", () => {
    const w = mountAttacks([{ id: "a1", name: "Frost Breath", attack_bonus: null, damage: "6d6", damage_type: "cold" }]);
    w.findAllComponents(RunnerPcAttackRow).at(-1)!.vm.$emit("attack");
    expect(w.emitted("roll-d20")).toBeUndefined();
  });

  it("rolls a custom attack that has a bonus, with that bonus, even when it is +0", () => {
    const w = mountAttacks([{ id: "a2", name: "Rapier", attack_bonus: 0, damage: "1d8", damage_type: "piercing" }]);
    w.findAllComponents(RunnerPcAttackRow).at(-1)!.vm.$emit("attack");
    const emitted = w.emitted("roll-d20") as [{ base: number; label: string; test: unknown }][];
    const ask = emitted[0][0];
    expect({ base: ask.base, label: ask.label, test: ask.test }).toEqual({ base: 0, label: "Rapier Attack", test: { roll: "attack" } });
  });
});

// A weapon held in the main hand, carried by the member, resolved from the stored items.
function hold(inv: Record<string, unknown>, item: Record<string, unknown>) {
  inventory.value = [{ id: "w1", name: "Weapon", quantity: 1, carried_by: "m1", location: "equipped", slot: "main_hand", is_equipped: true, is_identified: true, is_attuned: false, item_id: null, library_item_id: null, ...inv }];
  storedItems.value = [{ item_type: "weapon", subtype: null, tags: [], properties: [], requires_attunement: false, mechanics: {}, charges: null, damage_rolls: [{ dice: "1d8", type: "slashing" }], ...item }];
}
const lastAsk = (w: ReturnType<typeof mountAttacks>): RunnerD20Ask => (w.emitted("roll-d20") as [RunnerD20Ask][]).at(-1)![0];

describe("RunnerPcAttacks weapon magic and library weapons", () => {
  beforeEach(() => {
    consumeWeaponCharge.mockClear();
    throwWeapon.mockClear();
  });

  // Bug: the charge was found by item_id alone, so a library laser rifle (library_item_id) fired for free.
  it("spends the charge of a self-charged weapon that comes from the library", () => {
    hold({ library_item_id: "lib_rifle", name: "Laser Rifle" }, { id: "lib_rifle", name: "Laser Rifle", subtype: "ranged", charges: 7, properties: ["ammunition"] });
    const w = mountAttacks([]);
    const row = w.findAllComponents(RunnerPcAttackRow).find((r) => r.props("name") === "Laser Rifle")!;
    row.vm.$emit("attack");
    lastAsk(w).onResolved!(true, false, false);
    expect(consumeWeaponCharge).toHaveBeenCalledWith("w1", 7);
  });

  // Bug: a thrown library weapon dropped with no item (its description, image and rarity), because only item_id was read.
  it("drops a thrown library weapon with its item", () => {
    hold({ library_item_id: "lib_javelin", name: "Javelin" }, { id: "lib_javelin", name: "Javelin", properties: ["thrown"] });
    const w = mountAttacks([]);
    const row = w.findAllComponents(RunnerPcAttackRow).find((r) => r.props("name") === "Javelin" && r.text().includes("× 1"))!;
    row.vm.$emit("attack");
    lastAsk(w).onResolved!(true, false, false);
    expect(throwWeapon).toHaveBeenCalledWith(expect.objectContaining({ id: "w1" }), expect.objectContaining({ id: "lib_javelin" }), "Tamsin");
  });

  // Bug: the roll asked the 20-only range, so a keen blade's 19 never showed as a critical for the DM.
  it("asks for a melee weapon's own critical range", () => {
    hold({ item_id: "keen", name: "Keen Sword" }, { id: "keen", name: "Keen Sword", mechanics: { weapon: { crit_from: 19 } } });
    const w = mountAttacks([]);
    w.findAllComponents(RunnerPcAttackRow).find((r) => r.props("name") === "Keen Sword")!.vm.$emit("attack");
    expect(lastAsk(w).critFrom).toBe(19);
  });

  // Bug: the damage panel was given no extras and no natural 20, so a Flame Tongue's fire and a Vicious weapon's 7 were never offered.
  it("offers the weapon's extra damage, ticked for a natural 20 only once one fell", async () => {
    const extra = [{ label: "Vicious", dice: "7", on: "natural_20" }];
    hold({ item_id: "vic", name: "Vicious Sword" }, { id: "vic", name: "Vicious Sword", mechanics: { weapon: { extra } } });
    const w = mountAttacks([]);
    const row = w.findAllComponents(RunnerPcAttackRow).find((r) => r.props("name") === "Vicious Sword")!;
    row.vm.$emit("attack");
    lastAsk(w).onResolved!(true, true, true);
    row.vm.$emit("damage");
    await w.vm.$nextTick();
    expect(w.findComponent(DamageRiderPicker).props()).toMatchObject({ extra, natural20: true });
  });

  // Bug: a 19 that is a crit read as a natural 20 for the extra, so Vicious fired on a 19.
  it("does not call a critical a natural 20", async () => {
    const extra = [{ label: "Vicious", dice: "7", on: "natural_20" }];
    hold({ item_id: "vic", name: "Vicious Sword" }, { id: "vic", name: "Vicious Sword", mechanics: { weapon: { crit_from: 19, extra } } });
    const w = mountAttacks([]);
    const row = w.findAllComponents(RunnerPcAttackRow).find((r) => r.props("name") === "Vicious Sword")!;
    row.vm.$emit("attack");
    lastAsk(w).onResolved!(true, true, false);
    row.vm.$emit("damage");
    await w.vm.$nextTick();
    expect(w.findComponent(DamageRiderPicker).props()).toMatchObject({ defaultCritical: true, natural20: false });
  });

  // Bug: the damage of a shot was read after the last magic arrow left the quiver, so its +1 was lost between the two rolls.
  it("rolls the damage of a shot with the arrow it was made with, then forgets it", async () => {
    hold({ item_id: "bow", name: "Bow" }, { id: "bow", name: "Bow", subtype: "shortbow", properties: ["ammunition"] });
    const arrows = { id: "q", name: "Arrows", quantity: 1, carried_by: "m1", location: "belt", slot: null, is_container: false, is_identified: true, is_attuned: false, item_id: "arrows", library_item_id: null, current_charges: null };
    inventory.value = [...inventory.value, arrows];
    storedItems.value = [...storedItems.value, { id: "arrows", name: "Arrows", item_type: "ammunition", tags: ["arrow"], properties: [], requires_attunement: false, mechanics: { weapon: { damage: 1 } }, charges: null, damage_rolls: null }];
    const w = mountAttacks([]);
    const row = w.findAllComponents(RunnerPcAttackRow).find((r) => r.props("name") === "Bow")!;
    row.vm.$emit("attack");
    lastAsk(w).onResolved!(true, false, false);
    inventory.value = inventory.value.slice(0, 1);
    await w.vm.$nextTick();
    const bow = () => w.findAllComponents(RunnerPcAttackRow).find((r) => r.props("name") === "Bow")!;
    bow().vm.$emit("damage");
    await w.vm.$nextTick();
    expect(w.findComponent(DamageRiderPicker).props("modifier")).toBe(1);
    w.findComponent(DamageRiderPicker).vm.$emit("rolled", { total: 4, modifier: 1, label: "x", breakdown: [], isCrit: false, isFumble: false });
    await w.vm.$nextTick();
    bow().vm.$emit("damage");
    await w.vm.$nextTick();
    expect(w.findComponent(DamageRiderPicker).props("modifier")).toBe(0);
  });
});

// SRD 5.1 Archery: the runner's roll states what the weapon is, so the character's +2 on "ranged weapons" applies to the bow and not to a thrown javelin.
// Bug caught: the facts of a bow's or a throw's roll carrying only how it is delivered, so Archery was offered and never applied, or applied to a thrown melee weapon.
describe("RunnerPcAttacks states the kind of weapon on every attack roll", () => {
  const rowNamed = (w: ReturnType<typeof mountAttacks>, name: string, thrown: boolean) =>
    w.findAllComponents(RunnerPcAttackRow).find((r) => r.props("name") === name && r.text().includes("× 1") === thrown)!;

  it("a bow's shot is a ranged weapon, a thrown javelin a melee weapon delivered at range, and a swing a melee weapon", () => {
    hold({ library_item_id: "lib_bow", name: "Longbow" }, { id: "lib_bow", name: "Longbow", properties: ["ammunition"], weapon_range: "150/600", charges: 5, subtype: "ranged" });
    let w = mountAttacks([]);
    rowNamed(w, "Longbow", false).vm.$emit("attack");
    expect(lastAsk(w).test).toEqual({ roll: "attack", delivery: "ranged", with: "weapon", weapon: "ranged" });

    hold({ library_item_id: "lib_javelin", name: "Javelin" }, { id: "lib_javelin", name: "Javelin", properties: ["thrown"] });
    w = mountAttacks([]);
    rowNamed(w, "Javelin", true).vm.$emit("attack");
    expect(lastAsk(w).test).toEqual({ roll: "attack", delivery: "ranged", with: "weapon", weapon: "melee" });
    rowNamed(w, "Javelin", false).vm.$emit("attack");
    expect(lastAsk(w).test).toEqual({ roll: "attack", delivery: "melee", with: "weapon", weapon: "melee" });
  });
});

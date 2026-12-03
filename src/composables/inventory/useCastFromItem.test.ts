import { beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, ref } from "vue";
import { castBlockedReason, castCost, maxExtraCharges, useCastFromItem } from "./useCastFromItem";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";
import type { Spell } from "@/types/spell.types";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";

const mocks = vi.hoisted(() => ({
  promptRoll: vi.fn(),
  confirm: vi.fn(),
  startConcentration: vi.fn(),
  afterCast: vi.fn(),
  sendFlavorMessage: vi.fn(),
  sendRoll: vi.fn(),
}));

vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendFlavorMessage: mocks.sendFlavorMessage, sendRoll: mocks.sendRoll }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: mocks.promptRoll }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: mocks.confirm }) }));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref([{ id: "pm-1", name: "Ayla" }]) }) }));
vi.mock("@/composables/party/useConcentration", () => ({ useConcentration: () => ({ startConcentration: mocks.startConcentration }) }));
vi.mock("@/composables/party/useSpellEffectOffer", () => ({
  useSpellEffectOffer: () => ({ afterCast: mocks.afterCast, confirm: vi.fn(), dismiss: vi.fn(), dialog: ref({}) }),
}));

const inv = (over: Partial<PartyInventoryItem> = {}) => ({ id: "inv-1", name: "Wand of Fireballs", quantity: 1, carried_by: "pm-1", current_charges: null, ...over }) as PartyInventoryItem;
const wand = (over: Partial<Item> = {}) => ({ id: "w", name: "Wand of Fireballs", item_type: "wand", charges: 7, recharge: null, ...over }) as Item;
const fireball = (over: Partial<Spell> = {}) => ({ id: "fb", name: "Fireball", level: 3, concentration: false, damage_rolls: [{ dice: "8d6", type: "fire" }], higher_level_damage: { dice_per_level: "1d6", type: null }, healing_dice: null, ...over }) as unknown as Spell;

function setup(charges: number, features?: () => CharacterFeatures) {
  const chargeRef = ref(charges);
  const save = vi.fn().mockResolvedValue(undefined);
  const spend = vi.fn().mockResolvedValue(true);
  const remove = vi.fn();
  return { chargeRef, save, spend, remove, api: useCastFromItem({ charges: chargeRef, save, spend, remove, features }) };
}

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.promptRoll.mockResolvedValue({ total: 10 });
  mocks.confirm.mockResolvedValue(true);
  mocks.startConcentration.mockResolvedValue(true);
  mocks.afterCast.mockResolvedValue(undefined);
  mocks.sendFlavorMessage.mockResolvedValue(undefined);
});

describe("useCastFromItem: what a casting spends", () => {
  // Bug caught: every cast spending one charge, whatever the spell costs.
  it("spends the entry's cost, not one", async () => {
    const { api, spend, chargeRef } = setup(7);
    await api.cast({ inventoryRow: inv(), item: wand(), spell: fireball(), entry: { spell_id: "fb", cost: 3 } });
    expect(spend).toHaveBeenCalledWith({ id: "inv-1", from: null, to: 4 });
    expect(chargeRef.value).toBe(4);
  });

  // Bug caught: a cast going ahead with fewer charges than it costs, and the count clamped to 0 as if it had been paid.
  it("refuses, and casts nothing, when fewer charges are left than the cost", async () => {
    const { api, spend } = setup(2);
    const args = { inventoryRow: inv(), item: wand(), spell: fireball(), entry: { spell_id: "fb", cost: 3 } };
    expect(castBlockedReason(args, 2)).toBe("Needs 3 charges, 2 left");
    await api.cast(args);
    expect(spend).not.toHaveBeenCalled();
    expect(mocks.sendFlavorMessage).not.toHaveBeenCalled();
  });

  // Bug caught: a free cast (cost 0) writing the charge count anyway.
  it("spends nothing for a cost of 0, and casts with none left", async () => {
    const { api, spend } = setup(0);
    await api.cast({ inventoryRow: inv(), item: wand(), spell: fireball(), entry: { spell_id: "fb", cost: 0 } });
    expect(spend).not.toHaveBeenCalled();
    expect(mocks.sendFlavorMessage).toHaveBeenCalled();
  });

  it("charges an item without charges nothing, whatever the entry says", () => {
    expect(castCost(wand({ charges: null }), { spell_id: "fb", cost: 2 })).toBe(0);
  });

  // Bug caught: a scroll's last use leaving the row behind.
  it("removes a scroll's row on its last use, and lowers the stack before that", async () => {
    const scroll = wand({ item_type: "scroll", charges: null });
    const last = setup(0);
    await last.api.cast({ inventoryRow: inv({ quantity: 1 }), item: scroll, spell: fireball(), entry: { spell_id: "fb", cost: 1 } });
    expect(last.remove).toHaveBeenCalledWith("inv-1");
    const more = setup(0);
    await more.api.cast({ inventoryRow: inv({ quantity: 3 }), item: scroll, spell: fireball(), entry: { spell_id: "fb", cost: 1 } });
    expect(more.save).toHaveBeenCalledWith({ id: "inv-1", update: { quantity: 2 } });
    expect(more.remove).not.toHaveBeenCalled();
  });
});

describe("useCastFromItem: the level", () => {
  // Bug caught: an item that casts a spell above its own level rolling and concentrating at the spell's base level.
  it("rolls the damage and concentrates at the entry's level", async () => {
    const { api } = setup(7);
    await api.cast({ inventoryRow: inv(), item: wand(), spell: fireball({ concentration: true }), entry: { spell_id: "fb", cost: 5, level: 5 } });
    expect(mocks.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 6: 10 }, label: "Fireball · 10d6 fire damage" }));
    expect(mocks.startConcentration).toHaveBeenCalledWith(expect.objectContaining({ id: "pm-1" }), expect.anything(), { castAtLevel: 5 });
    expect(mocks.sendFlavorMessage).toHaveBeenCalledWith("casts Fireball at 5th level from Wand of Fireballs", "spell");
  });

  it("rolls the spell's own dice when the entry names no level", async () => {
    const { api } = setup(7);
    await api.cast({ inventoryRow: inv(), item: wand(), spell: fireball(), entry: { spell_id: "fb", cost: 1 } });
    expect(mocks.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 6: 8 } }));
  });
});

describe("useCastFromItem: destroyed on the last charge", () => {
  const entry = { spell_id: "fb", cost: 1 };
  const doomed = () => wand({ recharge: { when: "dawn", regain: "1d6+1", destroy_on_last: true } });

  // Bug caught: the item crumbling (or being removed) without a yes.
  it("rolls a d20 on the last charge, and removes the item only after a yes on a 1", async () => {
    mocks.promptRoll.mockImplementation(async (a: { label: string }) => (a.label.includes("last charge") ? { total: 1 } : { total: 10 }));
    const { api, remove } = setup(1);
    await api.cast({ inventoryRow: inv(), item: doomed(), spell: fireball({ damage_rolls: null }), entry });
    expect(mocks.promptRoll).toHaveBeenCalledWith({ counts: { 20: 1 }, modifier: 0, label: "Wand of Fireballs: last charge, d20" });
    expect(mocks.confirm).toHaveBeenCalledWith("The Wand of Fireballs crumbles. Remove it from the inventory?", expect.anything());
    expect(remove).toHaveBeenCalledWith("inv-1");
  });

  it("keeps the item when the answer is no", async () => {
    mocks.promptRoll.mockResolvedValue({ total: 1 });
    mocks.confirm.mockResolvedValue(false);
    const { api, remove } = setup(1);
    await api.spendCharges(inv(), doomed(), 1);
    expect(remove).not.toHaveBeenCalled();
  });

  // Bug caught: asking to remove the item on any roll.
  it("does not ask on a roll above 1", async () => {
    mocks.promptRoll.mockResolvedValue({ total: 2 });
    const { api, remove } = setup(1);
    await api.spendCharges(inv(), doomed(), 1);
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  // Bug caught: rolling for every charge, not just the last.
  it("does not roll while charges remain", async () => {
    const { api } = setup(3);
    await api.spendCharges(inv(), doomed(), 1);
    expect(mocks.promptRoll).not.toHaveBeenCalled();
  });

  // Bug caught: an item that is not destroyed on the last charge still rolling for it.
  it("never rolls without destroy_on_last", async () => {
    const { api } = setup(1);
    await api.spendCharges(inv(), wand({ recharge: { when: "dawn", regain: "1d6+1" } }), 1);
    expect(mocks.promptRoll).not.toHaveBeenCalled();
  });
});

describe("useCastFromItem: upcasting with extra charges", () => {
  const up = { spell_id: "fb", cost: 1, level: 3, upcast: true as const };

  // Bug caught: an entry that cannot upcast offering extra charges, or one that can offering more than the charges or 9th level allow.
  it("limits the extra charges to what is left and to 9th level, and to none without upcast", () => {
    expect(maxExtraCharges(wand(), up, fireball(), 7)).toBe(6);
    expect(maxExtraCharges(wand(), up, fireball(), 3)).toBe(2);
    expect(maxExtraCharges(wand(), { ...up, level: 8 }, fireball(), 7)).toBe(1);
    expect(maxExtraCharges(wand(), { ...up, level: undefined }, fireball({ level: 1 }), 20)).toBe(8);
    expect(maxExtraCharges(wand(), { spell_id: "fb", cost: 1, level: 3 }, fireball(), 7)).toBe(0);
    expect(maxExtraCharges(wand(), up, fireball(), 0)).toBe(0);
  });

  // Bug caught: extra charges spent but the spell still cast at the base level (or the level raised without paying for it).
  it("spends cost plus extra and casts at the raised level", async () => {
    const { api, spend } = setup(7);
    await api.cast({ inventoryRow: inv(), item: wand(), spell: fireball(), entry: up, extra: 2 });
    expect(spend).toHaveBeenCalledWith({ id: "inv-1", from: null, to: 4 });
    expect(mocks.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 6: 10 } }));
    expect(mocks.sendFlavorMessage).toHaveBeenCalledWith("casts Fireball at 5th level from Wand of Fireballs", "spell");
  });

  // Bug caught: a client asking for more extra charges than it holds, or on an entry that does not upcast, and the cast going ahead.
  it("refuses extra charges the item cannot take", async () => {
    const over = setup(3);
    await over.api.cast({ inventoryRow: inv(), item: wand(), spell: fireball(), entry: up, extra: 3 });
    const plain = setup(7);
    await plain.api.cast({ inventoryRow: inv(), item: wand(), spell: fireball(), entry: { spell_id: "fb", cost: 1, level: 3 }, extra: 1 });
    expect(over.spend).not.toHaveBeenCalled();
    expect(plain.spend).not.toHaveBeenCalled();
    expect(mocks.sendFlavorMessage).not.toHaveBeenCalled();
  });
});

describe("useCastFromItem: the spend comes first and is a compare-and-set", () => {
  const entry = { spell_id: "fb", cost: 1 };

  // Bug caught: the spend written from the screen's copy as stored `null` replaced by the displayed number, so another device's spend is overwritten.
  it("hands the stored count (null for full) as the value the write must still find", async () => {
    const full = setup(7);
    await full.api.cast({ inventoryRow: inv({ current_charges: null }), item: wand(), spell: fireball(), entry });
    expect(full.spend).toHaveBeenCalledWith({ id: "inv-1", from: null, to: 6 });
    const part = setup(5);
    await part.api.cast({ inventoryRow: inv({ current_charges: 5 }), item: wand(), spell: fireball(), entry });
    expect(part.spend).toHaveBeenCalledWith({ id: "inv-1", from: 5, to: 4 });
  });

  // Bug caught: a refused spend (the charges moved on another device) still casting for free, or leaving the screen decremented.
  it("casts nothing and restores the count when the compare-and-set changes no row", async () => {
    const { api, spend, chargeRef } = setup(7);
    spend.mockResolvedValue(false);
    await api.cast({ inventoryRow: inv(), item: wand(), spell: fireball(), entry });
    expect(mocks.sendFlavorMessage).not.toHaveBeenCalled();
    expect(mocks.promptRoll).not.toHaveBeenCalled();
    expect(chargeRef.value).toBe(7);
  });

  // Bug caught: a spend that fails to save being swallowed and the spell cast anyway.
  it("casts nothing, and does not swallow the error, when the spend throws", async () => {
    const { api, spend, chargeRef } = setup(7);
    spend.mockRejectedValue(new Error("offline"));
    await expect(api.cast({ inventoryRow: inv(), item: wand(), spell: fireball(), entry })).rejects.toThrow("offline");
    expect(mocks.sendFlavorMessage).not.toHaveBeenCalled();
    expect(chargeRef.value).toBe(7);
  });

  // Bug caught: the charges spent before the cast, and then kept, when the caster declines to drop the spell they concentrate on.
  it("gives the charges back when concentration is declined", async () => {
    mocks.startConcentration.mockResolvedValue(false);
    const { api, spend, chargeRef } = setup(7);
    await api.cast({ inventoryRow: inv(), item: wand(), spell: fireball({ concentration: true }), entry });
    expect(spend).toHaveBeenLastCalledWith({ id: "inv-1", from: 6, to: 7 });
    expect(chargeRef.value).toBe(7);
    expect(mocks.sendFlavorMessage).not.toHaveBeenCalled();
  });

  // Bug caught: the destroy-on-last d20 asked before the cast's own rolls, so the crumble prompt interrupts the spell.
  it("asks the last-charge d20 after the spell's rolls, not before", async () => {
    const order: string[] = [];
    mocks.promptRoll.mockImplementation(async (a: { label: string }) => {
      order.push(a.label.includes("last charge") ? "d20" : "damage");
      return { total: 10 };
    });
    const { api } = setup(1);
    await api.cast({ inventoryRow: inv(), item: wand({ recharge: { when: "dawn", regain: "1d6+1", destroy_on_last: true } }), spell: fireball(), entry });
    expect(order).toEqual(["damage", "d20"]);
  });

  // Bug caught: "Spend a charge" and a cast running together and writing the same count twice.
  it("lets only one of cast and spend run at a time", async () => {
    const { api, spend } = setup(7);
    let release: (v: boolean) => void = () => {};
    spend.mockReturnValueOnce(new Promise<boolean>((r) => { release = r; }));
    const first = api.cast({ inventoryRow: inv(), item: wand(), spell: fireball(), entry });
    expect(await api.spendCharges(inv(), wand(), 1)).toBe(false);
    release(true);
    await first;
    expect(spend).toHaveBeenCalledTimes(1);
  });
});

describe("useCastFromItem: a spell rider on the damage (#1409)", () => {
  const holding = (riders: unknown[]) => () => ({ riders: vi.fn(() => riders) }) as unknown as CharacterFeatures;

  // Bug caught: the item's damage rolling at once for a carrier holding Potent Spellcasting, so the rider is never offered.
  it("waits on the rider picker instead of rolling when the carrier holds a spell rider", async () => {
    const { api } = setup(7, holding([{ id: "r" }]));
    const done = api.cast({ inventoryRow: inv(), item: wand(), spell: fireball({ attack_type: "ranged_spell" }), entry: { spell_id: "fb", cost: 1 } });
    await vi.waitFor(() => expect(api.pendingDamage.value).not.toBeNull());
    expect(mocks.promptRoll).not.toHaveBeenCalled();
    expect(api.pendingDamage.value).toMatchObject({ member: { id: "pm-1" }, spellLevel: 3, label: "Fireball", canCrit: true, lines: [{ dice: "8d6", type: "fire" }] });
    api.settleDamage();
    await done;
    expect(api.pendingDamage.value).toBeNull();
  });

  // Bug caught: a scroll used up while the picker is still open, which closes the panel and the picker with it.
  it("uses the scroll up only after the damage is settled", async () => {
    const { api, remove } = setup(7, holding([{ id: "r" }]));
    const done = api.cast({ inventoryRow: inv(), item: wand({ item_type: "scroll", charges: null }), spell: fireball(), entry: { spell_id: "fb", cost: 0 } });
    await vi.waitFor(() => expect(api.pendingDamage.value).not.toBeNull());
    expect(remove).not.toHaveBeenCalled();
    api.settleDamage();
    await done;
    expect(remove).toHaveBeenCalledWith("inv-1");
  });

  // Bug caught: the panel closing with the picker open left the cast suspended for good: isCasting stuck true, the scroll never used up.
  it("finishes the cast when the owning scope goes away with the picker open", async () => {
    const scope = effectScope();
    const remove = vi.fn();
    const api = scope.run(() => useCastFromItem({ charges: ref(7), save: vi.fn(), spend: vi.fn().mockResolvedValue(true), remove, features: holding([{ id: "r" }]) }))!;
    const done = api.cast({ inventoryRow: inv(), item: wand({ item_type: "scroll", charges: null }), spell: fireball(), entry: { spell_id: "fb", cost: 0 } });
    await vi.waitFor(() => expect(api.pendingDamage.value).not.toBeNull());
    expect(api.isCasting.value).toBe(true);
    scope.stop();
    await done;
    expect(api.isCasting.value).toBe(false);
    expect(remove).toHaveBeenCalledWith("inv-1");
    expect(api.pendingDamage.value).toBeNull();
  });

  // Bug caught: the picker replacing the roll for every carrier, so one with no rider can no longer roll damage.
  it("rolls at once when the carrier holds no rider", async () => {
    const { api } = setup(7, holding([]));
    await api.cast({ inventoryRow: inv(), item: wand(), spell: fireball(), entry: { spell_id: "fb", cost: 1 } });
    expect(api.pendingDamage.value).toBeNull();
    expect(mocks.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 6: 8 } }));
  });

  // Bug caught: the rider lookup using the level the item casts at, offering a cantrip rider for an upcast levelled spell.
  it("asks for riders by the spell's own level, not the level it is cast at", async () => {
    const riders = vi.fn(() => []);
    const { api } = setup(7, () => ({ riders }) as unknown as CharacterFeatures);
    await api.cast({ inventoryRow: inv(), item: wand(), spell: fireball(), entry: { spell_id: "fb", cost: 5, level: 5 } });
    expect(riders).toHaveBeenCalledWith({ kind: "spell", level: 3 });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { castBlockedReason, castCost, useCastFromItem } from "./useCastFromItem";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";
import type { Spell } from "@/types/spell.types";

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

const inv = (over: Partial<PartyInventoryItem> = {}) => ({ id: "inv-1", name: "Wand of Fireballs", quantity: 1, carried_by: "pm-1", ...over }) as PartyInventoryItem;
const wand = (over: Partial<Item> = {}) => ({ id: "w", name: "Wand of Fireballs", item_type: "wand", charges: 7, recharge: null, ...over }) as Item;
const fireball = (over: Partial<Spell> = {}) => ({ id: "fb", name: "Fireball", level: 3, concentration: false, damage_rolls: [{ dice: "8d6", type: "fire" }], higher_level_damage: { dice_per_level: "1d6", type: null }, healing_dice: null, ...over }) as unknown as Spell;

function setup(charges: number) {
  const chargeRef = ref(charges);
  const save = vi.fn().mockResolvedValue(undefined);
  const remove = vi.fn();
  return { chargeRef, save, remove, api: useCastFromItem({ charges: chargeRef, save, remove }) };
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
    const { api, save, chargeRef } = setup(7);
    await api.cast({ inventoryRow: inv(), item: wand(), spell: fireball(), entry: { spell_id: "fb", cost: 3 } });
    expect(save).toHaveBeenCalledWith({ id: "inv-1", update: { current_charges: 4 } });
    expect(chargeRef.value).toBe(4);
  });

  // Bug caught: a cast going ahead with fewer charges than it costs, and the count clamped to 0 as if it had been paid.
  it("refuses, and casts nothing, when fewer charges are left than the cost", async () => {
    const { api, save } = setup(2);
    const args = { inventoryRow: inv(), item: wand(), spell: fireball(), entry: { spell_id: "fb", cost: 3 } };
    expect(castBlockedReason(args, 2)).toBe("Needs 3 charges, 2 left");
    await api.cast(args);
    expect(save).not.toHaveBeenCalled();
    expect(mocks.sendFlavorMessage).not.toHaveBeenCalled();
  });

  // Bug caught: a free cast (cost 0) writing the charge count anyway.
  it("spends nothing for a cost of 0, and casts with none left", async () => {
    const { api, save } = setup(0);
    await api.cast({ inventoryRow: inv(), item: wand(), spell: fireball(), entry: { spell_id: "fb", cost: 0 } });
    expect(save).not.toHaveBeenCalled();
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

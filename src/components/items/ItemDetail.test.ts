// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import type { Item } from "@/types/item.types";
import ItemDetail from "./ItemDetail.vue";
import ItemBasesBlock from "./ItemBasesBlock.vue";

const h = vi.hoisted(() => ({
  create: vi.fn(), update: vi.fn(), push: vi.fn(), replace: vi.fn(),
  offers: true, openAdvisor: vi.fn(), filler: null as null | { context: () => unknown; apply: (r: string) => void },
}));

vi.mock("vue-router", () => ({ useRouter: () => ({ push: h.push, replace: h.replace }), useRoute: () => ({ query: {} }) }));
vi.mock("@/composables/items/useItems", () => ({
  useCreateItem: () => ({ mutateAsync: h.create }),
  useUpdateItem: () => ({ mutateAsync: h.update }),
  useDeleteItem: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/rules/useGameSystem", () => ({ useGameSystem: () => ({ offers: () => h.offers }) }));
vi.mock("@/ai/ask/useAdvisorOpen", () => ({
  useAdvisorOpen: (_id: string, filler: { context: () => unknown; apply: (r: string) => void }) => {
    h.filler = filler;
    return { open: h.openAdvisor };
  },
}));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn(), notify: vi.fn() }) }));
vi.mock("@/composables/spells/useSpellIndex", () => ({ useSpellIndex: () => ({ data: ref([]), isLoading: ref(false) }) }));
vi.mock("@/composables/spells/useSpellsByIds", () => ({ useSpellsByIds: () => ({ data: ref(new Map()) }) }));
vi.mock("@/composables/library/useSourceTitles", () => ({ useSourceTitles: () => ({ labelFor: () => null }) }));
vi.mock("@/composables/currency/useCurrency", () => ({ useCurrency: () => ({ currency: ref({ denominations: [], default_key: "gp" }) }) }));
vi.mock("@/scriptorium/public/composables/useScriptorium", () => ({ useCreateScriptoriumBook: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "campaign-1" }) }));
vi.mock("pinia", async (orig) => ({ ...(await orig<typeof import("pinia")>()), storeToRefs: () => ({ activeCampaignId: ref("campaign-1") }) }));

const stubs = {
  EntityImageBlock: true,
  RichTextEditor: true,
  CampaignScopeField: true,
  TagInput: true,
  WeightInput: true,
  DiceExprInput: true,
  ItemWrittenContentsCard: true,
  DraftConflictNotice: true,
  PaywallModal: true,
  ItemBasesBlock: true,
};

function base(over: Partial<Item> = {}): Item {
  return {
    id: "item-1", user_id: "me", name: "Test Item", item_type: "gear", subtype: null, rarity: "mundane",
    requires_attunement: false, attunement_requirements: null, weight: null, cost: null, damage_rolls: null,
    armor: null, mechanics: {}, properties: [], charges: null, recharge: null, description: "",
    source: null, tags: [], bundle_items: null, image_url: null, is_arcane_focus: false, mundane_description: null,
    mundane_image_url: null, curse_description: null, campaign_id: null, dm_notes: null, content: null,
    content_player_writable: false, created_at: "", updated_at: "", ...over,
  } as unknown as Item;
}

const open = (item: Item | null) => mount(ItemDetail, { props: { item }, global: { stubs } });
const CHAIN = { kind: "body", category: "heavy", base: 16, dex: "none" } as const;
const RING_EFFECT: PassiveEffect = { kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }], when: { attuned: true } };

beforeEach(() => {
  vi.clearAllMocks();
  h.offers = true;
  h.update.mockResolvedValue(undefined);
  h.create.mockResolvedValue({ id: "new" });
});

describe("ItemDetail armour and effects (#911 wave 5b)", () => {
  // Bug caught: the editor still binding the dropped `armor_class` text, so a chosen armour was never saved.
  it("saves the armour a preset filled, and only the armour", async () => {
    const w = open(base({ item_type: "armor" }));
    await w.findAll("select").find((s) => s.text().includes("Chain mail"))?.setValue("chain_mail");
    await (w.vm as unknown as { save: () => Promise<void> }).save();
    await flushPromises();
    expect(h.update.mock.calls[0][0].update).toEqual({ armor: { kind: "body", category: "heavy", base: 16, dex: "none", strength: 13, stealth_disadvantage: true } });
  });

  // Bug caught: a ring changed from an armor keeping the armour's numbers, so it saved with chain mail's AC.
  it("drops armour that does not fit the type it is saved as", async () => {
    const w = open(base({ item_type: "armor", armor: CHAIN }));
    const type = w.findAll("select").find((s) => s.text().includes("Wondrous"));
    await type?.setValue("ring");
    await (w.vm as unknown as { save: () => Promise<void> }).save();
    await flushPromises();
    expect(h.update.mock.calls[0][0].update).toMatchObject({ item_type: "ring", armor: null });
  });

  // Bug caught: an item's effects edited and lost, because the draft never carried `mechanics`.
  it("saves an effect added in the Effects section", async () => {
    const w = open(base({ item_type: "ring" }));
    await w.findAll("button").find((b) => b.text() === "Add an effect")?.trigger("click");
    await (w.vm as unknown as { save: () => Promise<void> }).save();
    await flushPromises();
    expect(h.update.mock.calls[0][0].update.mechanics).toEqual({ passive: [{ kind: "d20_mode", test: { roll: "any" }, mode: "advantage" }] });
  });

  // Bug caught: weapon magic edited and lost, or kept hidden on an item that is no longer a weapon (as armour once was).
  it("saves a weapon's magic, and drops it when the type is no longer a weapon", async () => {
    const w = open(base({ item_type: "weapon", rarity: "uncommon", mechanics: { weapon: { attack: 1, damage: 1, magical: true } } }));
    expect(w.text()).toContain("Weapon magic");
    await w.findAll("button").find((b) => b.text() === "+2")?.trigger("click");
    await (w.vm as unknown as { save: () => Promise<void> }).save();
    await flushPromises();
    expect(h.update.mock.calls[0][0].update.mechanics).toEqual({ weapon: { attack: 2, damage: 2, magical: true } });
    vi.clearAllMocks();
    h.update.mockResolvedValue(undefined);
    await w.findAll("select").find((s) => s.text().includes("Wondrous"))?.setValue("ring");
    expect(w.text()).not.toContain("Weapon magic");
    await (w.vm as unknown as { save: () => Promise<void> }).save();
    await flushPromises();
    expect(h.update.mock.calls[0][0].update).toMatchObject({ item_type: "ring", mechanics: {} });
  });

  // Bug caught: an entry's armour magic lost on save, or kept where it means nothing: on an item with armour of its own, or one that is not armour.
  it("saves what an armour entry does to its bases, and only there", async () => {
    const save = async (w: ReturnType<typeof open>) => {
      vi.clearAllMocks();
      h.update.mockResolvedValue(undefined);
      await (w.vm as unknown as { save: () => Promise<void> }).save();
      await flushPromises();
      return h.update.mock.calls[0][0].update.mechanics;
    };
    const entry = () => open(base({ item_type: "armor", rarity: "uncommon", bases: { items: [{ item: "srd_plate" }] } }));
    const tick = async (w: ReturnType<typeof open>) => {
      await w.findAllComponents({ name: "AppCheckbox" }).find((c) => c.text().includes("No Strength requirement"))?.get("input").setValue(true);
    };
    const w = entry();
    await tick(w);
    expect(await save(w)).toEqual({ armor: { no_strength: true } });
    await w.findAll("select").find((s) => s.text().includes("Wondrous"))?.setValue("weapon");
    expect(w.text()).not.toContain("Armor magic");
    expect(await save(w)).toEqual({});
    const plain = entry();
    await tick(plain);
    await save(plain);
    plain.findComponent({ name: "ItemBasesBlock" }).vm.$emit("update:bases", null);
    await flushPromises();
    expect(plain.text()).not.toContain("Armor magic");
    expect(await save(plain)).toEqual({});
  });

  // Bug caught: an item whose armour or effects do not parse being saved anyway: it would wear as something other than what was written.
  it("refuses to save armour or effects the rules would refuse, and says why", async () => {
    const bad = open(base({ item_type: "armor", armor: { ...CHAIN, base: 99 } as never }));
    const api = bad.vm as unknown as { save: () => Promise<void>; canSave: boolean };
    expect(api.canSave).toBe(false);
    expect(bad.text()).toContain("armor.base");
    await bad.find('input[placeholder="Item name…"]').setValue("Renamed");
    await api.save();
    expect(h.update).not.toHaveBeenCalled();
    const effects = open(base({ item_type: "ring", mechanics: { passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] }, { kind: "ac_bonus", add: [{ kind: "flat", value: 1 }], when: { armor: "sideways" } } as never] } }));
    expect((effects.vm as unknown as { canSave: boolean }).canSave).toBe(false);
  });

  it("is saveable with valid armour and effects", () => {
    const ok = open(base({ item_type: "ring", mechanics: { passive: [RING_EFFECT] } }));
    expect((ok.vm as unknown as { canSave: boolean }).canSave).toBe(true);
  });

  // Bug caught: a new item created without `armor`/`mechanics`, rows the database refuses (not null) or that wear as nothing.
  it("creates a new item with its armour and effects", async () => {
    const w = open(null);
    await w.find('input[placeholder="Item name…"]').setValue("Plain Shield");
    await w.findAll("select").find((s) => s.text().includes("Wondrous"))?.setValue("shield");
    await w.find('input[min="-10"]').setValue("2");
    await (w.vm as unknown as { save: () => Promise<void> }).save();
    await flushPromises();
    expect(h.create.mock.calls[0][0]).toMatchObject({ item_type: "shield", armor: { kind: "shield", bonus: 2 }, mechanics: {} });
  });
});

describe("ItemDetail worn slot (#1305)", () => {
  const wornSelect = (w: ReturnType<typeof open>) => w.findAll("select").find((s) => s.text().includes("Not worn"))!;
  const save = async (w: ReturnType<typeof open>) => {
    await (w.vm as unknown as { save: () => Promise<void> }).save();
    await flushPromises();
  };

  // Bug caught: a new "Boots of Speed" saved with no worn_slot, so it fitted no foot until the DM found the select.
  it("starts a new item's select from its name and saves that slot", async () => {
    const w = open(null);
    await w.find('input[placeholder="Item name…"]').setValue("Boots of Speed");
    expect(wornSelect(w).element.value).toBe("feet");
    await save(w);
    expect(h.create.mock.calls[0][0]).toMatchObject({ worn_slot: "feet" });
  });

  // Bug caught: the suggestion kept overwriting a slot the DM had chosen as they went on typing the name.
  it("stops suggesting once the DM has chosen", async () => {
    const w = open(null);
    await w.find('input[placeholder="Item name…"]').setValue("Boots of Speed");
    await wornSelect(w).setValue("hands");
    await w.find('input[placeholder="Item name…"]').setValue("Boots of Speed Mk II");
    await save(w);
    expect(h.create.mock.calls[0][0]).toMatchObject({ worn_slot: "hands" });
  });

  // Bug caught: an existing item re-derived from its name on open, wearing a "Belt of Hill Giant Strength" the DM had set to Not worn.
  it("never re-derives the slot of an existing item", async () => {
    const w = open(base({ name: "Boots of Speed", item_type: "wondrous_item", worn_slot: null }));
    expect(wornSelect(w).element.value).toBe("");
    await w.find('input[placeholder="Item name…"]').setValue("Boots of Speed II");
    expect(wornSelect(w).element.value).toBe("");
  });

  it("writes the chosen slot to worn_slot and leaves the tags alone", async () => {
    const w = open(base({ tags: ["magic"], worn_slot: null }));
    await wornSelect(w).setValue("neck");
    await save(w);
    expect(h.update.mock.calls[0][0].update).toEqual({ worn_slot: "neck" });
  });
});

describe("ItemDetail ration (#1305)", () => {
  const save = async (w: ReturnType<typeof open>) => {
    await (w.vm as unknown as { save: () => Promise<void> }).save();
    await flushPromises();
  };

  // Bug caught: a DM's own travel food could only count by its name or a tag; the checkbox is what marks it a ration.
  it("marks a provision as a day's ration", async () => {
    const w = open(base({ item_type: "provision", is_ration: false }));
    await w.get("input[data-testid=item-is-ration]").setValue(true);
    await save(w);
    expect(h.update.mock.calls[0][0].update).toEqual({ is_ration: true });
  });

  // Bug caught: an item changed from a provision to gear kept counting as food on the road.
  it("is never a ration once it is not a provision", async () => {
    const w = open(base({ item_type: "provision", is_ration: true }));
    expect(w.find("[data-testid=item-is-ration]").exists()).toBe(true);
    (w.vm as unknown as { itemType: string }).itemType = "gear";
    await flushPromises();
    expect(w.find("[data-testid=item-is-ration]").exists()).toBe(false);
    await save(w);
    expect(h.update.mock.calls[0][0].update).toMatchObject({ is_ration: false });
  });
});

describe("ItemDetail on bases (#1359)", () => {
  const WOUNDING = { name: "{base} of Wounding", items: [{ item: "srd_longsword" }, { item: "srd_greatsword" }] };
  const save = async (w: ReturnType<typeof open>) => {
    await (w.vm as unknown as { save: () => Promise<void> }).save();
    await flushPromises();
  };

  // Bug caught: an entry with bases still saved its own damage, properties and weight, which the base held would then contradict.
  it("saves the list and empties the item's own stats when it has bases", async () => {
    const w = open(base({ item_type: "weapon", rarity: "rare", weight: 3, properties: ["Versatile"], mastery: "sap", weapon_range: "5 ft", damage_rolls: [{ dice: "1d8", type: "slashing" }] as never }));
    w.findComponent(ItemBasesBlock).vm.$emit("update:bases", WOUNDING);
    await flushPromises();
    await save(w);
    expect(h.update.mock.calls[0][0].update).toMatchObject({ bases: WOUNDING, weight: null, damage_rolls: null, properties: [], mastery: null, weapon_range: null });
  });

  // Bug caught: the weapon and weight blocks stayed on screen for an entry with bases, inviting numbers that were then thrown away.
  it("hides the entry's own weapon stats and weight once it has bases", async () => {
    const w = open(base({ item_type: "weapon", rarity: "rare", bases: WOUNDING as never }));
    expect(w.text()).not.toContain("Weight");
    expect(w.text()).not.toContain("Versatile Damage");
    await w.findComponent(ItemBasesBlock).vm.$emit("update:bases", null);
    await flushPromises();
    expect(w.text()).toContain("Weight");
    expect(w.text()).toContain("Versatile Damage");
  });

  // Bug caught: removing the last base left the stats blank, so the item became a weapon with no damage and no way to say so.
  it("an emptied list saves as no bases at all", async () => {
    const w = open(base({ item_type: "weapon", rarity: "rare", bases: WOUNDING as never }));
    w.findComponent(ItemBasesBlock).vm.$emit("update:bases", null);
    await flushPromises();
    await save(w);
    expect(h.update.mock.calls[0][0].update).toMatchObject({ bases: null });
  });

  // Bug caught: a ring changed from a weapon kept its bases and saved them, which the database would then hold on a row that cannot be held on one.
  it("drops bases when the type cannot come on them", async () => {
    const w = open(base({ item_type: "weapon", rarity: "rare", bases: WOUNDING as never }));
    await w.findAll("select").find((s) => s.text().includes("Wondrous"))?.setValue("ring");
    await save(w);
    expect(h.update.mock.calls[0][0].update).toMatchObject({ item_type: "ring", bases: null });
  });

  // Bug caught: a list that does not parse (no placeholder in the name pattern) saved anyway.
  it("refuses to save bases the rules would refuse", async () => {
    const w = open(base({ item_type: "weapon", rarity: "rare", bases: { name: "Wounding", items: [{ item: "a" }] } as never }));
    expect((w.vm as unknown as { canSave: boolean }).canSave).toBe(false);
    await w.find('input[placeholder="Item name…"]').setValue("Renamed");
    await save(w);
    expect(h.update).not.toHaveBeenCalled();
  });
});

describe("ItemDetail charges as data (#1403)", () => {
  const api = (w: ReturnType<typeof open>) => w.vm as unknown as { save: () => Promise<void>; canSave: boolean };
  const wand = (over: Partial<Item> = {}) => base({ item_type: "wand", rarity: "rare", charges: 7, ...over });

  // Bug caught: the recharge re-read from words every time the editor opened, so "Regains 1d6+1 at dawn" came back as a roll of "Regains 1d6+1".
  it("opens a recharge as its fields and saves a changed time, keeping the amount and the destroy flag", async () => {
    const w = open(wand({ recharge: { when: "dawn", regain: "1d6+1", destroy_on_last: true } }));
    expect((w.find('[data-testid="item-recharge-when"]').element as HTMLSelectElement).value).toBe("dawn");
    expect((w.find('[data-testid="item-recharge-regain"]').element as HTMLInputElement).value).toBe("1d6+1");
    await w.find('[data-testid="item-recharge-when"]').setValue("long_rest");
    await api(w).save();
    await flushPromises();
    expect(h.update.mock.calls[0][0].update).toEqual({ recharge: { when: "long_rest", regain: "1d6+1", destroy_on_last: true } });
  });

  // Bug caught: choosing a time giving a recharge with no amount, which regains nothing.
  it("a new recharge regains all, and Never removes it", async () => {
    const w = open(wand());
    await w.find('[data-testid="item-recharge-when"]').setValue("dusk");
    await api(w).save();
    await flushPromises();
    expect(h.update.mock.calls[0][0].update).toEqual({ recharge: { when: "dusk", regain: "all" } });
    vi.clearAllMocks();
    h.update.mockResolvedValue(undefined);
    await w.find('[data-testid="item-recharge-when"]').setValue("");
    await api(w).save();
    await flushPromises();
    expect(h.update.mock.calls[0][0].update).toEqual({ recharge: null });
  });

  // Bug caught: an amount like "lots" saved as the recharge, which the rules then cannot roll.
  it("refuses to save an amount that is neither dice nor a number", async () => {
    const w = open(wand({ recharge: { when: "dawn", regain: "all" } }));
    await w.find('[data-testid="item-recharge-all"] input, input[data-testid="item-recharge-all"]').setValue(false);
    await w.find('[data-testid="item-recharge-regain"]').setValue("lots");
    expect(api(w).canSave).toBe(false);
    expect(w.text()).toContain("dice");
    await w.find('[data-testid="item-recharge-regain"]').setValue("3");
    expect(api(w).canSave).toBe(true);
  });

  // Bug caught: a spell's cost lost on save (every casting costing one charge again), or the wand's other rules dropped with it.
  it("saves the cost set on a spell and keeps the item's other rules", async () => {
    const spells = [{ spell_id: "srd_fireball", cost: 1 }, { spell_id: "srd_fly", cost: 2, level: 4 }];
    const w = open(wand({ mechanics: { passive: [RING_EFFECT], spells } }));
    await w.find('[data-testid="item-spell-cost-srd_fireball"]').setValue("3");
    await w.find('[data-testid="item-spell-level-srd_fireball"]').setValue("5");
    await api(w).save();
    await flushPromises();
    expect(h.update.mock.calls[0][0].update.mechanics).toEqual({
      passive: [RING_EFFECT],
      spells: [{ spell_id: "srd_fireball", cost: 3, level: 5 }, { spell_id: "srd_fly", cost: 2, level: 4 }],
    });
  });

  it("clears a level back to the spell's own", async () => {
    const w = open(wand({ mechanics: { spells: [{ spell_id: "srd_fly", cost: 2, level: 4 }] } }));
    await w.find('[data-testid="item-spell-level-srd_fly"]').setValue("");
    await api(w).save();
    await flushPromises();
    expect(h.update.mock.calls[0][0].update.mechanics).toEqual({ spells: [{ spell_id: "srd_fly", cost: 2 }] });
  });
});

describe("ItemDetail Advise on price", () => {
  const advise = (w: ReturnType<typeof open>) => w.find('[data-testid="item-advise-price"]');

  // Bug caught: the button shown in a game system with no item vault feature, or missing where the vault exists.
  it("shows the button only where the game system offers the item vault", () => {
    expect(advise(open(base())).exists()).toBe(true);
    h.offers = false;
    expect(advise(open(base())).exists()).toBe(false);
  });

  // Bug caught: the card starting from defaults instead of this form's rarity, or a potion not read as used up.
  it("hands the card the form's rarity and whether its type is used up, and opens it", async () => {
    const w = open(base({ item_type: "potion", rarity: "uncommon" }));
    await advise(w).trigger("click");
    expect(h.openAdvisor).toHaveBeenCalled();
    expect(h.filler?.context()).toEqual({ rarity: "uncommon", consumable: true, cost: "" });
  });

  // Bug caught: the card not knowing the Cost the editor already holds, so Apply overwrites it unannounced.
  it("hands the card the Cost text the form holds now", async () => {
    open(base({ cost: "50 gp" }));
    expect(h.filler?.context()).toMatchObject({ cost: "50 gp" });
  });

  // Bug caught: Apply writing nowhere, or saving the item instead of filling the Cost field.
  it("writes the applied price into the Cost field without saving", async () => {
    const w = open(base());
    h.filler?.apply("400 gp");
    await flushPromises();
    expect((w.find('input[placeholder^="e.g. 50"]').element as HTMLInputElement).value).toBe("400 gp");
    expect(h.update).not.toHaveBeenCalled();
  });
});

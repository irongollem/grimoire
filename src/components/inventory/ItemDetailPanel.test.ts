import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { reactive, ref } from "vue";
import ItemDetailPanel from "./ItemDetailPanel.vue";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";
import { useLowArt } from "@/composables/useLowArt";

const mocks = vi.hoisted(() => ({
  updateItem: vi.fn(),
  spendCharges: vi.fn(),
  isDM: false,
  spells: [] as unknown[],
  afterCast: vi.fn(),
  startConcentration: vi.fn(),
  riders: [] as unknown[],
}));

vi.mock("@/components/items/GiveToMenu.vue", () => ({
  default: { name: "GiveToMenu", props: ["item", "disabled"], emits: ["given"], template: "<div class='give-to' />" },
}));
vi.mock("@/composables/items/usePartyInventory", () => ({
  useUpdateInventoryItem: () => ({ mutateAsync: mocks.updateItem }),
}));
vi.mock("@/composables/items/useSpendInventoryCharges", () => ({
  useSpendInventoryCharges: () => ({ mutateAsync: mocks.spendCharges }),
}));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({
  useCampaignMessages: () => ({ sendFlavorMessage: vi.fn(() => Promise.resolve()), sendRoll: vi.fn(() => Promise.resolve()) }),
}));
vi.mock("@/composables/dice/usePromptedRoll", () => ({
  usePromptedRoll: () => ({ promptRoll: vi.fn() }),
}));
vi.mock("@/composables/player/useReadItems", () => ({
  useMarkRead: () => ({ mutate: vi.fn() }),
}));
vi.mock("@tanstack/vue-query", async () => {
  const { ref: refOf } = await import("vue");
  return { useQuery: () => ({ data: refOf([]) }) };
});
vi.mock("@/composables/spells/useSpellsByIds", async () => {
  const { computed: computedOf } = await import("vue");
  return { useSpellsByIds: () => ({ data: computedOf(() => new Map((mocks.spells as Array<{ id: string }>).map((s) => [s.id, s]))) }) };
});
vi.mock("@/composables/party/useParty", async () => {
  const { ref: refOf } = await import("vue");
  return { useParty: () => ({ data: refOf([{ id: "pm-1", name: "Ayla" }]) }) };
});
vi.mock("@/composables/features/useCharacterFeatures", () => ({ useCharacterFeatures: () => ({ riders: () => mocks.riders }) }));
vi.mock("@/components/features/SpellDamagePicker.vue", () => ({ default: { name: "SpellDamagePicker", props: ["member", "spellLevel", "lines"], template: "<div class='damage-picker' />" } }));
vi.mock("@/composables/party/useConcentration", () => ({ useConcentration: () => ({ startConcentration: mocks.startConcentration }) }));
vi.mock("@/composables/party/useSpellEffectOffer", async () => {
  const { ref: refOf } = await import("vue");
  return { useSpellEffectOffer: () => ({ afterCast: mocks.afterCast, confirm: vi.fn(), dismiss: vi.fn(), dialog: refOf({ open: false, spellName: "", candidates: [], busy: false }) }) };
});
// The stores below are plain reactive stubs, not Pinia stores, so storeToRefs has to be handed refs.
vi.mock("pinia", async (importOriginal) => ({
  ...(await importOriginal<typeof import("pinia")>()),
  storeToRefs: (store: Record<string, unknown>) => ({
    activeCampaignId: ref(store.activeCampaignId),
    activeCampaign: ref(store.activeCampaign),
  }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => reactive({ isDM: mocks.isDM, linkedPartyMemberId: "pm-1" }),
}));
vi.mock("@/aiTable/public/table", () => ({
  useTableUiStore: () => reactive({ playingAs: false, playingAsMemberId: null }),
}));
vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => reactive({ activeCampaignId: "campaign-1", activeCampaign: { user_id: "dm-1" } }),
}));

function makeInv(overrides: Partial<PartyInventoryItem> = {}): PartyInventoryItem {
  return {
    id: "inv-1",
    campaign_id: "campaign-1",
    user_id: "dm-1",
    item_id: "item-1",
    library_item_id: null,
    base_library_item_id: null,
    name: "Bag of Holding",
    quantity: 1,
    carried_by: null,
    location: "stored",
    slot: null,
    is_container: false,
    container_id: null,
    is_attuned: false,
    is_equipped: false,
    notes: null,
    current_charges: null,
    updated_at: "",
    is_identified: true,
    quality: "standard",
    sort_order: 0,
    curse_revealed: false,
    ...overrides,
  };
}

function mountPanel(inv: PartyInventoryItem, extra: Record<string, unknown> = {}) {
  return mount(ItemDetailPanel, {
    props: { inv, vaultItem: null, attunedCount: 0, equipOptions: [], ...extra },
    global: { stubs: { RichTextEditor: true, RichTextViewer: true, ItemDocumentSection: true } },
  });
}

function findButton(wrapper: VueWrapper, label: string) {
  const button = wrapper.findAllComponents({ name: "AppButton" }).find((b) => b.props("label") === label);
  if (!button) throw new Error(`no AppButton labelled "${label}" — have: ${wrapper.findAllComponents({ name: "AppButton" }).map((b) => b.props("label")).join(" | ")}`);
  return button;
}

function editor(wrapper: VueWrapper) {
  return wrapper.findComponent({ name: "RichTextEditor" });
}

beforeEach(() => {
  mocks.isDM = false;
  mocks.updateItem.mockReset();
  mocks.updateItem.mockResolvedValue(undefined);
  mocks.spendCharges.mockReset();
  mocks.spendCharges.mockResolvedValue(true);
  mocks.spells = [];
  mocks.afterCast.mockReset();
  mocks.afterCast.mockResolvedValue(undefined);
  mocks.startConcentration.mockReset();
  mocks.startConcentration.mockResolvedValue(true);
  mocks.riders = [];
});

it("omits the stat block when an inventory row has no catalogue details", () => {
  const wrapper = mountPanel(makeInv({ name: "Light Crossbow", item_id: null }));
  expect(wrapper.findComponent({ name: "ItemStatBlock" }).exists()).toBe(false);
  expect(findButton(wrapper, "Drop to chat").exists()).toBe(true);
});

describe("ItemDetailPanel — Notes (#809)", () => {
  it("shows an Add a note button when the item has no note yet", () => {
    const wrapper = mountPanel(makeInv({ notes: null }));
    expect(findButton(wrapper, "Add a note").exists()).toBe(true);
    expect(editor(wrapper).exists()).toBe(false);
  });

  it("opens the editor, seeded empty, when Add a note is clicked", async () => {
    const wrapper = mountPanel(makeInv({ notes: null }));
    await findButton(wrapper, "Add a note").trigger("click");

    expect(editor(wrapper).exists()).toBe(true);
    expect(editor(wrapper).props("modelValue")).toBeNull();
  });

  it("saves the typed note against the inventory row id and returns to the viewer", async () => {
    const wrapper = mountPanel(makeInv({ id: "inv-42", notes: null }));
    await findButton(wrapper, "Add a note").trigger("click");

    editor(wrapper).vm.$emit("update:modelValue", "Whispers when unsheathed");
    await findButton(wrapper, "Save").trigger("click");
    await flushPromises();

    expect(mocks.updateItem).toHaveBeenCalledWith({
      id: "inv-42",
      update: { notes: "Whispers when unsheathed" },
    });
    expect(editor(wrapper).exists()).toBe(false);
    expect(findButton(wrapper, "Edit").exists()).toBe(true);
  });

  it("writes null when the editor is saved empty", async () => {
    const wrapper = mountPanel(makeInv({ id: "inv-7", notes: null }));
    await findButton(wrapper, "Add a note").trigger("click");
    await findButton(wrapper, "Save").trigger("click");
    await flushPromises();

    expect(mocks.updateItem).toHaveBeenCalledWith({ id: "inv-7", update: { notes: null } });
  });

  it("discards the draft on Cancel without calling the mutation", async () => {
    const wrapper = mountPanel(makeInv({ notes: "Original note" }));
    await findButton(wrapper, "Edit").trigger("click");

    editor(wrapper).vm.$emit("update:modelValue", "Something else entirely");
    await findButton(wrapper, "Cancel").trigger("click");
    await flushPromises();

    expect(mocks.updateItem).not.toHaveBeenCalled();
    expect(editor(wrapper).exists()).toBe(false);
    expect(wrapper.findComponent({ name: "RichTextViewer" }).props("content")).toBe("Original note");
  });
});

// The modal teleports to <body>, so wrapper.text() is empty: read the page, and unmount each test.
const mounted: VueWrapper[] = [];
afterEach(() => { mounted.splice(0).forEach((w) => w.unmount()); });
const pageText = () => document.body.textContent ?? "";

function mountWith(inv: PartyInventoryItem, vaultItem: Record<string, unknown> | null, extra: Record<string, unknown> = {}) {
  const wrapper = mount(ItemDetailPanel, {
    props: { inv, vaultItem: vaultItem as never, attunedCount: 0, equipOptions: [], ...extra },
    global: { stubs: { RichTextEditor: true, RichTextViewer: true, ItemDocumentSection: true } },
  });
  mounted.push(wrapper);
  return wrapper;
}
const labels = (w: VueWrapper) => w.findAllComponents({ name: "AppButton" }).map((b) => b.props("label"));

describe("ItemDetailPanel actions row", () => {
  const sword = { id: "v1", item_type: "weapon", rarity: "mundane", tags: [], name: "Sword" };

  it("shows Unequip, not Equip, for a worn item", () => {
    const w = mountWith(makeInv({ location: "equipped", slot: "body" }), sword);
    expect(labels(w)).toContain("Unequip");
    expect(labels(w)).not.toContain("Equip");
  });

  it("equips straight into the only free slot", async () => {
    const w = mountWith(makeInv({ carried_by: "pm-1", location: "backpack" }), sword, {
      equipOptions: [{ slot: "ring", label: "Ring", free: true }],
    });
    await findButton(w, "Equip").trigger("click");
    expect(w.emitted("equip")).toEqual([["ring"]]);
  });

  it("asks which slot when there is a real choice", async () => {
    const w = mountWith(makeInv({ carried_by: "pm-1", location: "backpack" }), sword, {
      equipOptions: [
        { slot: "main_hand", label: "Main hand", free: true },
        { slot: "off_hand", label: "Off hand", free: true },
      ],
    });
    await findButton(w, "Equip").trigger("click");
    expect(w.emitted("equip")).toBeUndefined();
    await findButton(w, "Off hand").trigger("click");
    expect(w.emitted("equip")).toEqual([["off_hand"]]);
  });

  it("disables Equip and says why when every slot is taken", () => {
    const w = mountWith(makeInv({ location: "backpack" }), sword, {
      equipOptions: [{ slot: "body", label: "Body", free: false }],
    });
    expect(findButton(w, "Equip").props("disabled")).toBe(true);
    expect(pageText()).toContain("Your body is taken");
  });

  it("uses the last of a stack on Consume by emitting, and decrements otherwise", async () => {
    const potion = { id: "v2", item_type: "potion", rarity: "common", tags: [], name: "Healing" };
    const one = mountWith(makeInv({ id: "inv-9", quantity: 1 }), potion);
    await findButton(one, "Consume").trigger("click");
    expect(one.emitted("consume")).toEqual([["inv-9"]]);

    const many = mountWith(makeInv({ id: "inv-9", quantity: 3 }), potion);
    await findButton(many, "Consume").trigger("click");
    await flushPromises();
    expect(mocks.updateItem).toHaveBeenCalledWith({ id: "inv-9", update: { quantity: 2 } });
  });

  it("blocks a fourth attunement with a plain message", () => {
    const ring = { id: "v3", item_type: "ring", rarity: "rare", tags: [], name: "Ring", requires_attunement: true };
    const w = mountWith(makeInv({ is_attuned: false }), ring, { attunedCount: 3 });
    expect(findButton(w, "Attune").props("disabled")).toBe(true);
    expect(pageText()).toContain("attuned to 3 items");
  });

  it("offers no attunement while unidentified", () => {
    const ring = { id: "v3", item_type: "ring", rarity: "rare", tags: [], name: "Ring", requires_attunement: true };
    const w = mountWith(makeInv({ is_identified: false }), ring);
    expect(labels(w)).not.toContain("Attune");
    expect(pageText()).toContain("Art object");
    expect(pageText()).not.toContain("Rare");
  });

  it("emits dropToChat", async () => {
    const w = mountWith(makeInv(), sword);
    await findButton(w, "Drop to chat").trigger("click");
    expect(w.emitted("dropToChat")).toHaveLength(1);
  });
});

describe("ItemDetailPanel quality (#1102)", () => {
  it("lets the DM change a row's quality, writing it through the update", async () => {
    mocks.isDM = true;
    const wrapper = mountPanel(makeInv({ id: "inv-9" }));
    const select = wrapper.findComponent({ name: "AppSelect" });
    expect(select.exists()).toBe(true);
    select.vm.$emit("update:modelValue", "fine");
    await flushPromises();
    expect(mocks.updateItem).toHaveBeenCalledWith({ id: "inv-9", update: { quality: "fine" } });
  });

  it("shows a player the badge but no control", () => {
    const wrapper = mountPanel(makeInv({ quality: "fine" }));
    expect(wrapper.findComponent({ name: "AppSelect" }).exists()).toBe(false);
    expect(wrapper.findComponent({ name: "QualityBadge" }).props("quality")).toBe("fine");
  });
});

describe("ItemDetailPanel unidentified items", () => {
  const relic = {
    id: "v7", item_type: "wondrous", rarity: "legendary", tags: [], name: "Sunblade",
    description: "TRUE: a blade of sunlight.", mundane_description: "A plain hilt.",
    image_url: "https://img.example.invalid/true.webp", mundane_image_url: "https://img.example.invalid/hilt.webp",
    charges: 3, curse_description: "TRUE CURSE: it hungers.",
  };
  const shown = (w: VueWrapper) => w.findAllComponents({ name: "RichTextViewer" }).map((v) => v.props("content"));
  const imageSrcs = (w: VueWrapper) => w.findAllComponents({ name: "FocalImage" }).map((i) => i.props("src"));

  it("shows the mundane description and picture, never the true ones, and no charges", () => {
    const w = mountWith(makeInv({ is_identified: false, current_charges: 3 }), relic);
    expect(shown(w)).toContain("A plain hilt.");
    expect(shown(w)).not.toContain("TRUE: a blade of sunlight.");
    expect(imageSrcs(w)).toContain("https://img.example.invalid/hilt.webp");
    expect(imageSrcs(w)).not.toContain("https://img.example.invalid/true.webp");
    expect(labels(w).some((l) => String(l).startsWith("Spend a charge"))).toBe(false);
    expect(pageText()).not.toContain("Charges");
  });

  it("shows the true description, picture and charges once identified", () => {
    const w = mountWith(makeInv({ is_identified: true, current_charges: 3 }), relic);
    expect(shown(w)).toContain("TRUE: a blade of sunlight.");
    expect(imageSrcs(w)).toContain("https://img.example.invalid/true.webp");
    expect(labels(w)).toContain("Spend a charge (3 left)");
  });

  it("keeps a curse from the player until the DM reveals it, and lets the DM hide it again", async () => {
    const hidden = mountWith(makeInv({ curse_revealed: false }), relic);
    expect(shown(hidden)).not.toContain("TRUE CURSE: it hungers.");
    const revealed = mountWith(makeInv({ curse_revealed: true }), relic);
    expect(shown(revealed)).toContain("TRUE CURSE: it hungers.");

    const dm = mountWith(makeInv({ id: "inv-3", curse_revealed: true }), relic, { canIdentify: true });
    const toggle = dm.findAllComponents({ name: "AppButton" }).find((b) => b.classes().length >= 0 && b.props("emphasis") === "outline" && b.props("tone") === "caution" && b.props("size") === "xs");
    await toggle!.trigger("click");
    await flushPromises();
    expect(mocks.updateItem).toHaveBeenCalledWith({ id: "inv-3", update: { curse_revealed: false } });
  });
});

describe("ItemDetailPanel notes with nothing in them", () => {
  it("saves a note that is only an empty paragraph as no note", async () => {
    const wrapper = mountPanel(makeInv({ id: "inv-8", notes: null }));
    await findButton(wrapper, "Add a note").trigger("click");
    editor(wrapper).vm.$emit("update:modelValue", JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] }));
    await findButton(wrapper, "Save").trigger("click");
    await flushPromises();
    expect(mocks.updateItem).toHaveBeenCalledWith({ id: "inv-8", update: { notes: null } });
  });
});

describe("ItemDetailPanel in low art (#1179)", () => {
  const { setLowArt } = useLowArt();
  afterEach(() => {
    setLowArt(false);
  });
  const vaultItem = { id: "bag-1", image_url: "https://cdn.test/bag.webp", image_focal_point: null, requires_attunement: false } as unknown as Item;
  // The panel sits in a modal that teleports to the body, so its markup is read from there.
  const open = () =>
    mount(ItemDetailPanel, {
      attachTo: document.body,
      props: { inv: makeInv(), vaultItem, attunedCount: 0, equipOptions: [] },
      global: { stubs: { RichTextEditor: true, RichTextViewer: true, ItemDocumentSection: true, AiImageBadge: true } },
    });

  it("the inventory panel still downloads the item's picture in low art: no img, no picture column", () => {
    setLowArt(true);
    const w = open();
    expect(document.body.querySelector("img")).toBeNull();
    expect(document.body.innerHTML).not.toContain("11rem_1fr");
    w.unmount();
  });

  it("keeps the picture reachable behind a Portrait button", () => {
    setLowArt(true);
    const w = open();
    expect(document.body.textContent).toContain("Portrait");
    w.unmount();
  });

  it("with low art off it paints the picture and offers no Portrait button", () => {
    const w = open();
    expect(document.body.querySelector("img")).not.toBeNull();
    expect(document.body.textContent).not.toContain("Portrait");
    w.unmount();
  });
});

describe("ItemDetailPanel on a held item (#1359)", () => {
  const held = { id: "11111111-2222-4333-8444-555555555555@srd_longsword", item_type: "weapon", rarity: "rare", tags: [], name: "Longsword of Wounding", content: "{}" };

  // Bug caught: written entries players add to a held item were filed under `entry@base`, a key no item_entries row can hold, so they were lost or refused.
  it("hands the written-contents section the entry's id, not the held reference", () => {
    const w = mountWith(makeInv({}), held);
    expect(w.findComponent({ name: "ItemDocumentSection" }).props("item")).toMatchObject({ id: "11111111-2222-4333-8444-555555555555", name: "Longsword of Wounding" });
  });

  it("leaves an item that is not held on a base as it is", () => {
    const plain = { ...held, id: "11111111-2222-4333-8444-555555555555" };
    const w = mountWith(makeInv({}), plain);
    expect(w.findComponent({ name: "ItemDocumentSection" }).props("item")).toBe(plain);
  });
});

describe("ItemDetailPanel: casting a spell from an item (#911 wave 10)", () => {
  const spell = (over: Record<string, unknown> = {}) => ({ id: "srd_srd_fly", name: "Fly", level: 3, school: "transmutation", concentration: true, damage_rolls: null, healing_dice: null, while_active: [{ kind: "speed", mode: "fly", op: "add", value: [{ kind: "flat", value: 60 }] }], ...over });
  const cast = (wrapper: VueWrapper) => findButton(wrapper, "Cast").trigger("click");
  // The spells an item casts are named in its rules (#1403): the panel reads them from `mechanics.spells`.
  const wandOfFly = { id: "wand-1", name: "Wand of Flight", item_type: "wand", charges: null, mechanics: { spells: [{ spell_id: "srd_srd_fly", cost: 1 }] } };

  // Bug caught: a cast button that hides what the cast costs, so a 5-charge Fireball reads like a 1-charge one.
  it("shows the cost on the Cast button and spends that many charges", async () => {
    mocks.spells = [spell({ concentration: false })];
    const wand = { ...wandOfFly, charges: 7, mechanics: { spells: [{ spell_id: "srd_srd_fly", cost: 3 }] } };
    const wrapper = mountPanel(makeInv({ carried_by: "pm-1", current_charges: 7 }), { vaultItem: wand });
    await findButton(wrapper, "Cast · 3 charges").trigger("click");
    await flushPromises();
    expect(mocks.spendCharges).toHaveBeenCalledWith({ id: "inv-1", from: 7, to: 4 });
  });

  // Bug caught: a Cast button that stays live with fewer charges than the cast costs.
  it("disables Cast, and says why, when fewer charges are left than it costs", () => {
    mocks.spells = [spell({ concentration: false })];
    const wand = { ...wandOfFly, charges: 7, mechanics: { spells: [{ spell_id: "srd_srd_fly", cost: 3 }] } };
    const wrapper = mountPanel(makeInv({ carried_by: "pm-1", current_charges: 2 }), { vaultItem: wand });
    const button = findButton(wrapper, "Cast · 3 charges");
    expect(button.props("disabled")).toBe(true);
    expect(button.props("tooltip")).toBe("Needs 3 charges, 2 left");
  });

  // Bug caught: a spell cast from an item putting its effect on nobody, because only the spell lists asked.
  it("puts what the spell does on somebody, from its carrier", async () => {
    mocks.spells = [spell({ concentration: false })];
    const wrapper = mountPanel(makeInv({ carried_by: "pm-1" }), { vaultItem: wandOfFly });
    await cast(wrapper);
    await flushPromises();
    expect(mocks.afterCast).toHaveBeenCalledWith(expect.objectContaining({ id: "srd_srd_fly" }), "pm-1");
  });

  // Bug caught: a concentration spell put on before its caster concentrates, which the database refuses; an item's cast never set it.
  it("has the carrier concentrate first when the spell asks for it", async () => {
    mocks.spells = [spell()];
    const wrapper = mountPanel(makeInv({ carried_by: "pm-1" }), { vaultItem: wandOfFly });
    await cast(wrapper);
    await flushPromises();
    expect(mocks.startConcentration).toHaveBeenCalledWith(expect.objectContaining({ id: "pm-1" }), expect.objectContaining({ id: "srd_srd_fly" }), { castAtLevel: 3 });
    expect(mocks.startConcentration.mock.invocationCallOrder[0]).toBeLessThan(mocks.afterCast.mock.invocationCallOrder[0]);
  });

  // Bug caught: an item's damage rolling at once for a carrier who holds a spell rider, so Potent Spellcasting is never offered.
  it("offers the damage rider picker for the carrier instead of rolling at once", async () => {
    mocks.spells = [spell({ concentration: false, damage_rolls: [{ dice: "8d6", type: "fire" }] })];
    mocks.riders = [{ id: "r" }];
    const wrapper = mountPanel(makeInv({ carried_by: "pm-1" }), { vaultItem: wandOfFly });
    await cast(wrapper);
    await flushPromises();
    const picker = wrapper.findComponent({ name: "SpellDamagePicker" });
    expect(picker.exists()).toBe(true);
    expect(picker.props("member")).toMatchObject({ id: "pm-1" });
    picker.vm.$emit("cancel");
    await flushPromises();
    expect(wrapper.findComponent({ name: "SpellDamagePicker" }).exists()).toBe(false);
  });

  // Bug caught: the picker told the level the item cast at (entry level 4 plus one extra charge = 5) or the entry's level, so a rider
  // keyed to the spell's own level (2) was offered or withheld wrongly.
  it("hands the picker the spell's own level, not the entry's or the level it is cast at", async () => {
    mocks.spells = [spell({ level: 2, concentration: false, damage_rolls: [{ dice: "8d6", type: "fire" }] })];
    mocks.riders = [{ id: "r" }];
    const wand = { ...wandOfFly, charges: 7, mechanics: { spells: [{ spell_id: "srd_srd_fly", cost: 1, level: 4, upcast: true }] } };
    const wrapper = mountPanel(makeInv({ carried_by: "pm-1", current_charges: 7 }), { vaultItem: wand });
    await wrapper.findComponent({ name: "AppSelect" }).vm.$emit("update:modelValue", 1);
    await findButton(wrapper, "Cast · 2 charges").trigger("click");
    await flushPromises();
    expect(mocks.startConcentration).not.toHaveBeenCalled();
    expect(wrapper.findComponent({ name: "SpellDamagePicker" }).props("spellLevel")).toBe(2);
  });

  // Bug caught: the picker shown to a carrier who holds no rider, adding a step to every item cast.
  it("shows no picker when the carrier holds no rider", async () => {
    mocks.spells = [spell({ concentration: false, damage_rolls: [{ dice: "8d6", type: "fire" }] })];
    const wrapper = mountPanel(makeInv({ carried_by: "pm-1" }), { vaultItem: wandOfFly });
    await cast(wrapper);
    await flushPromises();
    expect(wrapper.findComponent({ name: "SpellDamagePicker" }).exists()).toBe(false);
  });

  // Bug caught: a cast carried on after the player declined to drop their other concentration.
  it("casts nothing when the carrier will not drop the concentration they have", async () => {
    mocks.spells = [spell()];
    mocks.startConcentration.mockResolvedValue(false);
    const wrapper = mountPanel(makeInv({ carried_by: "pm-1" }), { vaultItem: wandOfFly });
    await cast(wrapper);
    await flushPromises();
    expect(mocks.afterCast).not.toHaveBeenCalled();
    expect(mocks.updateItem).not.toHaveBeenCalled();
  });

  // Bug caught: an item's cast of a concentration spell left the old concentration running beside it, whenever the spell puts nothing on anybody.
  it("has the carrier concentrate on any concentration spell, and on no other", async () => {
    mocks.spells = [spell({ while_active: [] })];
    await cast(mountPanel(makeInv({ carried_by: "pm-1" }), { vaultItem: wandOfFly }));
    await flushPromises();
    expect(mocks.startConcentration).toHaveBeenCalledTimes(1);
    mocks.startConcentration.mockClear();
    mocks.spells = [spell({ concentration: false, while_active: [] })];
    await cast(mountPanel(makeInv({ carried_by: "pm-1" }), { vaultItem: wandOfFly }));
    await flushPromises();
    expect(mocks.startConcentration).not.toHaveBeenCalled();
  });

  // Bug caught: a scroll used up (its row removed, its panel closed) under the question of whom the spell is on.
  it("waits for the question before a scroll is used up", async () => {
    mocks.spells = [spell({ concentration: false })];
    let answer = () => {};
    mocks.afterCast.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
    const wrapper = mountPanel(makeInv({ carried_by: "pm-1", quantity: 1 }), { vaultItem: { id: "scroll-1", name: "Scroll of Fly", item_type: "scroll", mechanics: { spells: [{ spell_id: "srd_srd_fly", cost: 1 }] }, charges: null } });
    await cast(wrapper);
    await flushPromises();
    expect(wrapper.emitted("consume")).toBeUndefined();
    answer();
    await flushPromises();
    expect(wrapper.emitted("consume")).toEqual([["inv-1"]]);
  });
});

describe("ItemDetailPanel — who drops and who gives (#1437 t7)", () => {
  const sword = { id: "item-1", rarity: "rare", image_url: "true.png", mundane_image_url: "plain.png", tags: [] } as unknown as Item;
  const giveTo = (w: VueWrapper) => w.findComponent({ name: "GiveToMenu" });
  const labels = (w: VueWrapper) => w.findAllComponents({ name: "AppButton" }).map((b) => b.props("label"));

  // Fails if the DM keeps "Drop to chat", or a player is offered the DM's menu.
  it("gives a player Drop to chat and the DM Give to…, never both", () => {
    const player = mountPanel(makeInv());
    expect(labels(player)).toContain("Drop to chat");
    expect(giveTo(player).exists()).toBe(false);

    mocks.isDM = true;
    const dm = mountPanel(makeInv({ quantity: 3 }), { vaultItem: sword });
    expect(labels(dm)).not.toContain("Drop to chat");
    expect(giveTo(dm).props("item")).toMatchObject({ quantity: 3, rarity: "rare", source: { kind: "party", id: "inv-1" } });
  });

  // Fails if the menu reads the row's own flag: the panel holds the row as opened, so the true art would reach the chat.
  it("hands out an item hidden a moment ago as unidentified", async () => {
    mocks.isDM = true;
    const w = mountPanel(makeInv({ is_identified: true }), { vaultItem: sword, canIdentify: true });
    await findButton(w, "Unidentify").trigger("click");
    expect(giveTo(w).props("item")).toMatchObject({ isIdentified: false });
  });

  it("tells the pack when the row has been given", () => {
    mocks.isDM = true;
    const w = mountPanel(makeInv());
    giveTo(w).vm.$emit("given");
    expect(w.emitted("given")).toHaveLength(1);
  });
});

describe("ItemDetailPanel sale price", () => {
  const amulet = { id: "item-1", name: "Amulet", item_type: "wondrous_item", rarity: "very_rare", cost: "4000 gp", charges: null, mechanics: {} };
  const asked = async (is_identified: boolean) => {
    const wrapper = mountWith(makeInv({ is_identified }), amulet);
    await findButton(wrapper, "List for Sale").trigger("click");
    return wrapper.findComponent({ name: "CoinInput" }).props("modelValue");
  };

  // Bug caught: "List for Sale" filling in the price of an item nobody has identified.
  it("fills in the catalogue price only once the item is identified", async () => {
    expect(await asked(false)).toEqual({});
    expect(await asked(true)).toEqual({ gp: 4000 });
  });
});

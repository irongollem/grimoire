import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import ItemSheet from "./ItemSheet.vue";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import type { Item } from "@/types/item.types";
import { useLowArt } from "@/composables/useLowArt";

vi.mock("@/composables/library/useSourceTitles", () => ({
  useSourceTitles: () => ({ labelFor: (source: string | null | undefined) => source ?? null }),
}));
const baseRows = vi.hoisted(() => ({ map: new Map<string, unknown>() }));
vi.mock("@/composables/items/useItemsByIds", () => ({ useItemsByIds: () => ({ data: { get value() { return baseRows.map; } } }) }));
vi.mock("@/composables/dungeon-features/useLootTables", () => ({ useLootTablesByItem: () => ref([]) }));
vi.mock("@/composables/campaign/useCampaigns", () => ({ useDmCampaigns: () => ({ data: ref([]) }) }));
vi.mock("pinia", async (importOriginal) => ({
  ...(await importOriginal<typeof import("pinia")>()),
  storeToRefs: () => ({ activeCampaignId: ref("campaign-1") }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({}) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ linkedPartyMemberId: null }) }));

const IDENTIFIED = "https://cdn.test/flame-tongue.webp";
const MUNDANE = "https://cdn.test/old-sword.webp";

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: "item-1",
    name: "Flame Tongue",
    item_type: "weapon",
    rarity: "very_rare",
    tags: [],
    description: "",
    image_url: IDENTIFIED,
    image_focal_point: null,
    mundane_image_url: MUNDANE,
    mundane_image_focal_point: null,
    ...overrides,
  } as unknown as Item;
}

// The real FocalImage, so a picture that is still drawn shows up as an img.
const stubs = {
  AiImageBadge: true,
  RouterLink: true,
  ItemDocumentSection: true,
  ConnectionsSection: true,
  RichTextViewer: true,
  WeaponMasteryBadge: true,
  CanonHere: { props: ["kind", "id"], template: "<div data-testid='canon-here' :data-kind='kind' :data-id='id' />" },
};
const open = (overrides: Partial<Item> = {}) => mount(ItemSheet, { props: { item: item(overrides) }, global: { stubs } });

describe("ItemSheet in low art (#1179)", () => {
  const { setLowArt } = useLowArt();
  afterEach(() => {
    setLowArt(false);
  });

  it("the item sheet still draws its picture column in low art: no img and no 18.75rem track", () => {
    setLowArt(true);
    const w = open();
    expect(w.find("img").exists()).toBe(false);
    expect(w.html()).not.toContain("18.75rem");
    // The left column's Type/Rarity box is gone: those values live on the fact line.
    expect(w.text().replace("Rarity VR", "")).not.toContain("Rarity");
    expect(w.text()).toContain("Very Rare");
  });

  it("turns the Identified/Mundane tabs into two Portrait buttons and hangs a VR rarity tab", () => {
    setLowArt(true);
    const w = open();
    const labels = w.findAll("button").map((b) => b.text());
    expect(labels).toContain("Identified");
    expect(labels).toContain("Mundane");
    expect(w.findAll(".sr-only").some((e) => e.text() === "Rarity VR")).toBe(true);
  });

  it("hides the Mundane button when the item has no mundane picture", () => {
    setLowArt(true);
    const labels = open({ mundane_image_url: null }).findAll("button").map((b) => b.text());
    expect(labels).toContain("Identified");
    expect(labels).not.toContain("Mundane");
  });

  it("with low art off the sheet paints its picture and has no rarity tab", () => {
    const w = open();
    expect(w.find("img").exists()).toBe(true);
    expect(w.findAll(".sr-only").some((e) => e.text() === "Rarity VR")).toBe(false);
  });
});

describe("ItemSheet clues (#1258 item 30)", () => {
  const UUID = "0b1f3c52-6a0e-4f5b-9a55-1c2d3e4f5a6b";
  const shown = (props: { item: Item; playerView?: boolean }) => mount(ItemSheet, { props, global: { stubs } });

  // Bug: a clue lying in an item never showed on the item, or showed to a player reading it.
  it("asks the canon about the item by its id for the DM, and never on a player's view", () => {
    expect(shown({ item: item({ id: UUID }) }).get("[data-testid=canon-here]").attributes()).toMatchObject({ "data-kind": "item", "data-id": UUID });
    expect(shown({ item: item({ id: UUID }), playerView: true }).find("[data-testid=canon-here]").exists()).toBe(false);
  });

  // Bug: a shared-library item (a text id, no row to put a clue in) asked the database a uuid question with a text id.
  it("does not ask for a library item, which has no row", () => {
    expect(shown({ item: item({ id: "srd_longsword" }) }).find("[data-testid=canon-here]").exists()).toBe(false);
  });
});

describe("ItemSheet armour and effects (#911 wave 5b)", () => {
  const UUID = "0b1f3c52-6a0e-4f5b-9a55-1c2d3e4f5a6b";
  const shown = (props: { item: Item; playerView?: boolean }) => mount(ItemSheet, { props, global: { stubs } });
  const CHAIN = { kind: "body", category: "heavy", base: 16, dex: "none" } as const;
  const RING: PassiveEffect = { kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }], when: { attuned: true } };

  // Bug caught: the sheet reading the dropped `armor_class` text, so a typed armour showed no armor class.
  it("words an armour's armor class from its structured armor", () => {
    const w = shown({ item: item({ id: UUID, item_type: "armor", armor: CHAIN, mechanics: {} }) });
    expect(w.text()).toContain("Armor Class");
    expect(w.text()).toContain("16");
  });

  // Bug caught: a body armour with no armour showing nothing, so the editor never learned why it adds nothing to AC.
  it("tells whoever can edit an untyped body armour to choose its armor type, and a library row to pick a typed version", () => {
    expect(shown({ item: item({ id: UUID, item_type: "armor", armor: null, mechanics: {} }) }).text()).toContain("Choose its armor type.");
    expect(shown({ item: item({ id: "srd_mithral_armor", item_type: "armor", armor: null, mechanics: {} }) }).text()).toContain("Pick a typed version, or customise it.");
  });

  // Bug caught: an entry on bases told to "pick a typed version": the base picked is what gives it its armor.
  it("says nothing of a missing armor to an entry that comes on bases", () => {
    expect(shown({ item: item({ id: "srd_mithral_armor", item_type: "armor", armor: null, mechanics: {}, bases: { items: [{ item: "srd_plate" }] } }) }).text()).not.toContain("Pick a typed version");
  });

  // Bug caught: a player told to edit an item they cannot, or an untyped ring (not body armour) told to choose armour.
  it("says nothing to a player, and nothing for an item that is not body armour", () => {
    expect(shown({ item: item({ id: UUID, item_type: "armor", armor: null, mechanics: {} }), playerView: true }).text()).not.toContain("Choose its armor type.");
    expect(shown({ item: item({ id: UUID, item_type: "ring", armor: null, mechanics: {} }) }).text()).not.toContain("Armor Class");
  });

  // Bug caught: an item's magic stored on it but never listed, so the DM cannot see what a ring does.
  it("lists the effects an item holds, in words", () => {
    const w = shown({ item: item({ id: UUID, item_type: "ring", armor: null, mechanics: { passive: [RING] } }) });
    expect(w.text()).toContain("Effects");
    expect(w.text()).toContain("needs attunement");
  });

  // Bug caught: two effects that read the same gave duplicate v-for keys, so Vue warned and could drop or reuse a row.
  it("lists two effects that read alike without a duplicate key", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const ac = (value: number): PassiveEffect => ({ kind: "ac_bonus", add: [{ kind: "flat", value }] });
    const ring = (passive: PassiveEffect[]) => item({ id: UUID, item_type: "ring", armor: null, mechanics: { passive } });
    const w = shown({ item: ring([ac(3), ac(1), ac(1), ac(4)]) });
    expect(w.findAll("li").length).toBe(4);
    // Vue checks keys when a list changes around its repeats, not on the first draw.
    await w.setProps({ item: ring([ac(3), ac(5), ac(1), ac(1), ac(6), ac(4)]) });
    expect(w.findAll("li").length).toBe(6);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("Duplicate keys"))).toEqual([]);
    warn.mockRestore();
  });

  // Bug caught: the sheet crashing, or inventing an empty Effects box, for an item whose `mechanics` the projection withheld (unidentified).
  it("lists no effects for an item whose rules were not given, and for one that has none", () => {
    expect(shown({ item: item({ id: UUID, item_type: "ring", armor: null, mechanics: {} }), playerView: true }).text()).not.toContain("Effects");
    expect(shown({ item: item({ id: UUID, item_type: "ring", armor: null, mechanics: undefined as never }), playerView: true }).text()).not.toContain("Effects");
  });
});

describe("ItemSheet on bases (#1359)", () => {
  const UUID = "11111111-2222-4333-8444-555555555555";
  const bases = { name: "{base} of Wounding", items: [{ item: "srd_longsword" }, { item: "srd_greatsword", image_url: "https://cdn.test/gs.webp" }] };
  const row = (id: string, name: string, over: object = {}) => ({ id, name, item_type: "weapon", weight: 3, cost: null, damage_rolls: [{ dice: "1d8", type: "slashing" }], armor: null, properties: ["versatile"], tags: [], mastery: null, weapon_range: null, versatile_damage: null, ...over });
  const entry = (over: Partial<Item> = {}) => item({ id: UUID, name: "Wounding", rarity: "rare", bases: bases as never, damage_rolls: null, cost: null, ...over });
  const mountEntry = (over: Partial<Item> = {}) => mount(ItemSheet, { props: { item: entry(over) }, global: { stubs } });

  // Bug caught: an entry with bases listed nothing, so the DM could not see what it comes on.
  it("an entry lists the bases it comes on, with their names", () => {
    baseRows.map = new Map([["srd_longsword", row("srd_longsword", "Longsword")], ["srd_greatsword", row("srd_greatsword", "Greatsword")]]);
    const w = mountEntry();
    expect(w.findAll("[data-test=comes-on-base]").map((b) => b.text())).toEqual(["Longsword", "Greatsword"]);
    expect(w.findAll("[data-test=comes-on-base]")).toHaveLength(2);
  });

  // Bug caught: picking a base changed nothing, or kept showing the entry's empty weapon block.
  it("picking a base previews the item held on it, and picking it again goes back", async () => {
    baseRows.map = new Map([["srd_longsword", row("srd_longsword", "Longsword")], ["srd_greatsword", row("srd_greatsword", "Greatsword")]]);
    const w = mountEntry();
    expect(w.text()).not.toContain("1d8 slashing");
    await w.findAll("[data-test=comes-on-base]")[0].trigger("click");
    expect(w.text()).toContain("1d8 slashing");
    await w.findAll("[data-test=comes-on-base]")[0].trigger("click");
    expect(w.text()).not.toContain("1d8 slashing");
  });

  // Bug caught: a held item (id `entry@base`) was judged "not a vault item" by its id, so its canon clues and connections vanished, or it asked the canon about an id no row has.
  it("a held item asks the canon and connections about its entry, and shows no picker", () => {
    const w = mount(ItemSheet, { props: { item: entry({ id: `${UUID}@srd_longsword`, name: "Longsword of Wounding" }) }, global: { stubs: { ...stubs, ConnectionsSection: { props: ["subject"], template: "<div data-testid='conn' :data-id='subject.id' />" } } } });
    expect(w.get("[data-testid=canon-here]").attributes()["data-id"]).toBe(UUID);
    expect(w.get("[data-testid=conn]").attributes()["data-id"]).toBe(UUID);
    expect(w.find("[data-test=comes-on]").exists()).toBe(false);
  });
});

// Bug: the reader of the Look up tab (#1437) carries the sheet's tie and canon editors, or a writable document.
describe("ItemSheet as a reader", () => {
  it("leaves out the canon clues and connections and hands the document over read only", () => {
    const id = "22222222-2222-4222-8222-222222222222";
    const read = (reader: boolean) => mount(ItemSheet, { props: { item: item({ id }), reader }, global: { stubs } });
    const sheet = read(false);
    expect(sheet.find("[data-testid=canon-here]").exists()).toBe(true);
    expect(sheet.findComponent({ name: "ConnectionsSection" }).exists()).toBe(true);
    const reader = read(true);
    expect(reader.find("[data-testid=canon-here]").exists()).toBe(false);
    expect(reader.findComponent({ name: "ConnectionsSection" }).exists()).toBe(false);
    const document = reader.findComponent({ name: "ItemDocumentSection" });
    expect(document.props("readOnly")).toBe(true);
    expect(document.props("canWriteEntries")).toBe(false);
  });
});

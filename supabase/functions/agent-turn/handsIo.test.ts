import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake } from "@/test/supabaseFake";
import { DND5E_CURRENCY } from "../../../src/systems/dnd5e/currency/dnd5eCurrency";
import { makeHandsStore } from "./handsIo";

const C = "c1";
const NPC = "npc-1";
const PM = "pm-1";
const ctx = { campaignId: C, userId: "u1", memberId: PM, memberName: "Brannor" };

const fake = createSupabaseFake();
const store = makeHandsStore(fake.client as unknown as SupabaseClient);

const FLAME = "srd_flame_tongue";
const flame = (base: string | null) => ({ item_id: null, library_item_id: FLAME, base_library_item_id: base });
const ref = (base: string | null) => ({ itemId: null, libraryItemId: FLAME, baseLibraryItemId: base });

const libraryRows = [
  { id: FLAME, name: "Flame Tongue", rarity: "rare", item_type: "weapon", cost: null, tags: [], bases: { items: [{ item: "srd_longsword" }, { item: "srd_greatsword" }] } },
  { id: "srd_longsword", name: "Longsword", rarity: "mundane", item_type: "weapon", cost: "15 gp", weight: 3, tags: [] },
  { id: "srd_greatsword", name: "Greatsword", rarity: "mundane", item_type: "weapon", cost: "50 gp", weight: 6, tags: [] },
];

beforeEach(() => {
  fake.reset();
  fake.seed("campaigns", [{ id: C, currency: DND5E_CURRENCY }]);
  fake.seed("party_members", [{ id: PM, campaign_id: C, coins: {} }]);
  fake.seed("npcs", [{ id: NPC, campaign_id: C, name: "Mara", disguise_name: null, is_revealed: true }]);
  fake.seed("library_items", libraryRows);
});

describe("hands: an entry on a base moves with its base (#1359)", () => {
  // Bug caught: the pack insert naming the entry alone, so what an NPC hands over arrives with no base and the
  // database refuses the row (or a greatsword becomes a longsword).
  it("hands the base to the player with the thing", async () => {
    fake.seed("npc_inventory", [{ id: "ni-1", campaign_id: C, npc_id: NPC, name: "Flame Tongue", quantity: 1, ...flame("srd_greatsword") }]);
    await store.apply(ctx, { kind: "to_player", from: { id: NPC, name: "Mara" }, thing: "Flame Tongue", quantity: 1 });
    expect(fake.rows("party_inventory")).toMatchObject([{ carried_by: PM, ...flame("srd_greatsword") }]);
    expect(fake.rows("npc_inventory")).toEqual([]);
  });

  // Bug caught: the NPC's twin found by item alone, so a Flame Tongue greatsword was folded into the NPC's longsword stack.
  it("joins the same item on the same base and keeps a different base apart", async () => {
    fake.seed("npc_inventory", [
      { id: "ni-long", campaign_id: C, npc_id: NPC, name: "Flame Tongue", quantity: 1, ...flame("srd_longsword") },
      { id: "ni-great", campaign_id: C, npc_id: NPC, name: "Flame Tongue", quantity: 1, ...flame("srd_greatsword") },
    ]);
    fake.seed("party_inventory", [{ id: "pi-1", campaign_id: C, carried_by: PM, name: "Flame Tongue", quantity: 1, ...flame("srd_greatsword") }]);
    await store.apply(ctx, { kind: "from_player", to: { id: NPC, name: "Mara" }, thing: "Flame Tongue", quantity: 1 });
    expect(fake.rows("npc_inventory").map((r) => [r.id, r.quantity])).toEqual([["ni-long", 1], ["ni-great", 2]]);
    expect(fake.rows("party_inventory")).toEqual([]);
  });

  // Bug caught: a thing handed over with no twin on that base joining another base's row instead of making its own.
  it("makes a row of its own for a base the NPC does not hold", async () => {
    fake.seed("npc_inventory", [{ id: "ni-long", campaign_id: C, npc_id: NPC, name: "Flame Tongue", quantity: 1, ...flame("srd_longsword") }]);
    fake.seed("party_inventory", [{ id: "pi-1", campaign_id: C, carried_by: PM, name: "Flame Tongue", quantity: 1, ...flame("srd_greatsword") }]);
    await store.apply(ctx, { kind: "from_player", to: { id: NPC, name: "Mara" }, thing: "Flame Tongue", quantity: 1 });
    expect(fake.rows("npc_inventory")).toMatchObject([{ id: "ni-long", quantity: 1 }, { quantity: 1, base_library_item_id: "srd_greatsword" }]);
  });

  // Bug caught: a library row never merged (the twin lookup was item_id only), so each hand-over of a library thing made a new row.
  it("merges a library item into the NPC's stack too", async () => {
    fake.seed("npc_inventory", [{ id: "ni-1", campaign_id: C, npc_id: NPC, name: "Rope", quantity: 1, item_id: null, library_item_id: "srd_rope", base_library_item_id: null }]);
    fake.seed("party_inventory", [{ id: "pi-1", campaign_id: C, carried_by: PM, name: "Rope", quantity: 1, item_id: null, library_item_id: "srd_rope", base_library_item_id: null }]);
    await store.apply(ctx, { kind: "from_player", to: { id: NPC, name: "Mara" }, thing: "Rope", quantity: 1 });
    expect(fake.rows("npc_inventory")).toMatchObject([{ id: "ni-1", quantity: 2 }]);
  });

  // Bug caught: what is bought or found written to the pack without its base.
  it("puts a taken, found or bought entry in the pack on its base", async () => {
    await store.apply(ctx, { kind: "take", thing: "Flame Tongue", quantity: 1, ref: ref("srd_longsword") });
    expect(fake.rows("party_inventory")).toMatchObject([{ ...flame("srd_longsword") }]);
  });

  // Bug caught: a shop and the floor naming and pricing the bare entry (a Flame Tongue at no price), and a ware losing its base.
  it("shows wares and loot as the composed thing, with its base", async () => {
    fake.seed("locations", [{ id: "loc-1", campaign_id: C }]);
    fake.seed("store_items", [{ id: "s1", location_id: "loc-1", visible: true, sort_order: 0, price_override: null, ...flame("srd_longsword") }]);
    fake.seed("loot_placements", [{ id: "lp1", campaign_id: C, kind: "item", dispatched_at: null, location_id: "loc-1", quantity: 1, label: "", payload: {}, sort_order: 0, source_type: "prepared", beat_id: null, ...flame("srd_greatsword") }]);
    const { possessions } = await store.load(C, PM, "loc-1", []);
    expect(possessions.wares).toMatchObject([{ name: "Flame Tongue (Longsword)", priceText: "4,015 gp", ref: ref("srd_longsword") }]);
    expect(possessions.loot).toMatchObject([{ name: "Flame Tongue (Greatsword)", ref: ref("srd_greatsword") }]);
  });

  // Bug caught: the chat line a found item leaves behind carrying only the entry, so claiming it again names no base.
  it("logs a found item with its base", async () => {
    fake.seed("loot_placements", [{ id: "lp1", campaign_id: C, kind: "item", dispatched_at: null, quest_id: null, beat_id: null, source_type: "prepared", source_id: null, quantity: 1, label: "", payload: {}, ...flame("srd_greatsword") }]);
    await store.apply(ctx, { kind: "loot", placementId: "lp1", thing: "Flame Tongue (Greatsword)", quantity: 1, ref: ref("srd_greatsword"), coins: null });
    expect(fake.rows("campaign_messages")[0].metadata).toMatchObject(flame("srd_greatsword"));
    expect(fake.rows("party_inventory")).toMatchObject([{ ...flame("srd_greatsword") }]);
  });
});

describe("hands: the rest of the party hold things too (#1397)", () => {
  const CHICORY = "pm-chicory";
  beforeEach(() => {
    fake.seed("party_members", [{ id: PM, campaign_id: C, coins: {}, name: "Toddy" }, { id: CHICORY, campaign_id: C, coins: {}, name: "Chicory" }]);
  });

  // Bug caught: only recorded characters were looked up, so handing a thing to a companion was refused as
  // "No character with that id is in this campaign" (a stolen cookie for Chicory).
  it("names a companion and moves a thing into their pack", async () => {
    expect(await store.characterName(C, CHICORY)).toBe("Chicory");
    fake.seed("party_inventory", [{ id: "pi-1", campaign_id: C, carried_by: PM, name: "Cookie", quantity: 1, item_id: null, library_item_id: null, base_library_item_id: null }]);
    await store.apply(ctx, { kind: "from_player", to: { id: CHICORY, name: "Chicory" }, thing: "Cookie", quantity: 1 });
    expect(fake.rows("party_inventory")).toMatchObject([{ carried_by: CHICORY, name: "Cookie", quantity: 1 }]);
    expect(fake.rows("npc_inventory")).toEqual([]);
  });

  // Bug caught: a companion's thing read from (or taken out of) npc_inventory, where a party member holds nothing.
  it("finds a companion's thing in their pack and hands it to the played character", async () => {
    fake.seed("party_inventory", [{ id: "pi-2", campaign_id: C, carried_by: CHICORY, name: "Holy Symbol", quantity: 1, item_id: null, library_item_id: null, base_library_item_id: null }]);
    expect(await store.belonging(C, CHICORY, "holy symbol")).toMatchObject({ rowId: "pi-2", owner: "Chicory" });
    await store.apply(ctx, { kind: "to_player", from: { id: CHICORY, name: "Chicory" }, thing: "Holy Symbol", quantity: 1 });
    expect(fake.rows("party_inventory")).toMatchObject([{ carried_by: PM, name: "Holy Symbol" }]);
  });
});

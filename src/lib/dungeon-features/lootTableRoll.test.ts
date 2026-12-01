import { describe, it, expect, vi, afterEach } from "vitest";
import {
  knownCoins,
  rebaseRolled,
  type RolledLootEntry,
  rollLootTable as rollUnder,
  type RolledItemEntry,
  type RolledCurrencyEntry,
  type RolledUnresolvedEntry,
  type LootPoolItem,
} from "@/lib/dungeon-features/lootTableRoll";
import { DND5E_CURRENCY } from "@/systems/dnd5e/currency/dnd5eCurrency";
import type { CurrencyConfig } from "@/lib/currency/currency";
import type { Item } from "@/types/item.types";
import type { LootEntry, LootTable } from "@/types/lootTable.types";

const DOLLARS: CurrencyConfig = {
  denominations: [
    { key: "dollar", name: "Dollar", abbr: "$", color: "#118833", value: 100, makes_change: true },
    { key: "cent", name: "Cent", abbr: "c", color: "#aa7733", value: 1, makes_change: true },
  ],
  default_key: "dollar",
};

/** Most tests roll under the 5e set; the currency tests pass their own. */
const rollLootTable = (table: LootTable, items: Map<string, LootPoolItem>) => rollUnder(table, items, DND5E_CURRENCY);

// ── Randomness control ──────────────────────────────────────────────────────
//
// rollLootTable consumes Math.random() in exactly two shapes:
//   - via rollDie(sides) = Math.floor(Math.random() * sides) + 1   (entryHits, dice qty)
//   - via Math.floor(Math.random() * pool.length)                  ("random" entry pick)
//
// randAt(roll, sides) returns the smallest Math.random() value that makes
// rollDie(sides) produce exactly `roll`. poolIndex(k, len) does the same for
// the pool-index pick. Both are exact (no floating point slop) because the
// numerator is always an integer strictly less than the denominator.

function randAt(roll: number, sides: number): number {
  return (roll - 1) / sides;
}

function poolIndex(k: number, len: number): number {
  return k / len;
}

/** Queue of Math.random() return values; throws if drained past its length
 *  (a stricter signal than silently repeating the last value) — this way an
 *  unexpected extra/missing random-consuming branch fails the test loudly. */
function stubRandom(values: number[]): void {
  let i = 0;
  vi.spyOn(Math, "random").mockImplementation(() => {
    if (i >= values.length) {
      throw new Error(`Math.random() called more times than the ${values.length} stubbed value(s)`);
    }
    return values[i++];
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

// ── Fixtures ─────────────────────────────────────────────────────────────────

function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    id: "item-default",
    user_id: "user-1",
    name: "Default Item",
    item_type: "gear",
    subtype: null,
    rarity: "common",
    requires_attunement: false,
    attunement_requirements: null,
    weight: null,
    cost: null,
    damage_rolls: null,
    armor: null,
    mechanics: {},
    properties: [],
    charges: null,
    recharge: null,
    spell_ids: [],
    weapon_range: null,
    versatile_damage: null,
    description: "",
    source: null,
    source_title: null,
    source_url: null,
    tags: [],
    bundle_items: null,
    image_url: null,
    image_focal_point: null,
    is_arcane_focus: false,
    mundane_description: null,
    mundane_image_url: null,
    mundane_image_focal_point: null,
    curse_description: null,
    campaign_id: null,
    dm_notes: null,
    content: null,
    content_player_writable: false,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeLootEntry(overrides: Partial<LootEntry> = {}): LootEntry {
  return {
    id: "entry-default",
    drop_chance: 100,
    ...overrides,
  };
}

function makeLootTable(entries: LootEntry[]): LootTable {
  return {
    id: "table-1",
    user_id: "user-1",
    campaign_id: null,
    name: "Test Table",
    description: null,
    cr_tier: "any",
    entries,
    tags: [],
    notes: null,
    monster_ids: [],
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

// ── entryHits: drop_chance resolution ───────────────────────────────────────

describe("rollLootTable — drop_chance resolution", () => {
  it("excludes an entry that never hits (drop_chance 0), even on the lowest possible d100 roll", () => {
    const item = makeItem({ id: "sword" });
    const entry = makeLootEntry({ id: "e1", drop_chance: 0, type: "item", item_id: "sword", fixed_qty: 5 });
    stubRandom([randAt(1, 100)]); // lowest possible roll — still excluded, since 1 <= 0 is false
    const result = rollLootTable(makeLootTable([entry]), new Map([["sword", item]]));
    expect(result).toEqual([]);
  });

  it("always hits when drop_chance >= 100, without consuming a d100 roll at all", () => {
    const item = makeItem({ id: "sword" });
    const entry = makeLootEntry({ id: "e1", drop_chance: 100, type: "item", item_id: "sword", fixed_qty: 3 });
    stubRandom([]); // any Math.random() call here would throw — proves entryHits short-circuits
    const result = rollLootTable(makeLootTable([entry]), new Map([["sword", item]]));
    expect(result).toHaveLength(1);
    expect((result[0] as RolledItemEntry).qty).toBe(3);
  });

  it("also short-circuits for drop_chance above 100", () => {
    const item = makeItem({ id: "sword" });
    const entry = makeLootEntry({ id: "e1", drop_chance: 150, type: "item", item_id: "sword", fixed_qty: 1 });
    stubRandom([]);
    const result = rollLootTable(makeLootTable([entry]), new Map([["sword", item]]));
    expect(result).toHaveLength(1);
  });

  it("boundary: a rolled value exactly equal to drop_chance counts as a hit (<=, not <)", () => {
    const item = makeItem({ id: "sword" });
    const entry = makeLootEntry({ id: "e1", drop_chance: 42, type: "item", item_id: "sword", fixed_qty: 1 });
    stubRandom([randAt(42, 100)]);
    const result = rollLootTable(makeLootTable([entry]), new Map([["sword", item]]));
    expect(result).toHaveLength(1);
  });

  it("boundary: a rolled value one above drop_chance is a miss", () => {
    const item = makeItem({ id: "sword" });
    const entry = makeLootEntry({ id: "e1", drop_chance: 42, type: "item", item_id: "sword", fixed_qty: 1 });
    stubRandom([randAt(43, 100)]);
    const result = rollLootTable(makeLootTable([entry]), new Map([["sword", item]]));
    expect(result).toEqual([]);
  });
});

// ── rollQuantity ─────────────────────────────────────────────────────────────

describe("rollLootTable — quantity resolution", () => {
  it("rolls quantity from a dice expression", () => {
    const item = makeItem({ id: "arrow" });
    const entry = makeLootEntry({ id: "e1", drop_chance: 100, type: "item", item_id: "arrow", dice: "2d6" });
    stubRandom([randAt(4, 6), randAt(3, 6)]); // 4 + 3 = 7
    const result = rollLootTable(makeLootTable([entry]), new Map([["arrow", item]]));
    expect((result[0] as RolledItemEntry).qty).toBe(7);
  });

  it("falls back to fixed_qty when dice is null/empty", () => {
    const item = makeItem({ id: "arrow" });
    const entry = makeLootEntry({ id: "e1", drop_chance: 100, type: "item", item_id: "arrow", dice: null, fixed_qty: 5 });
    stubRandom([]);
    const result = rollLootTable(makeLootTable([entry]), new Map([["arrow", item]]));
    expect((result[0] as RolledItemEntry).qty).toBe(5);
  });

  it("defaults to quantity 1 when dice is empty and fixed_qty is absent", () => {
    const item = makeItem({ id: "arrow" });
    const entry = makeLootEntry({ id: "e1", drop_chance: 100, type: "item", item_id: "arrow", dice: "", fixed_qty: null });
    stubRandom([]);
    const result = rollLootTable(makeLootTable([entry]), new Map([["arrow", item]]));
    expect((result[0] as RolledItemEntry).qty).toBe(1);
  });

  it("honours an explicit fixed_qty of 0 as 'hit but nothing' — surfacing an unresolved entry, not defaulting to 1 (#487)", () => {
    // fixed_qty=0 is now distinguished from unset: it means "this entry hits but
    // grants nothing", which surfaces as a non_positive_quantity unresolved entry
    // rather than the old silent default of qty=1.
    const item = makeItem({ id: "arrow", name: "Arrow" });
    const entry = makeLootEntry({ id: "e1", drop_chance: 100, type: "item", item_id: "arrow", dice: null, fixed_qty: 0 });
    stubRandom([]);
    const result = rollLootTable(makeLootTable([entry]), new Map([["arrow", item]]));
    expect(result).toEqual([
      { type: "unresolved", entry_id: "e1", reason: "non_positive_quantity", wanted: "Arrow", notes: null } satisfies RolledUnresolvedEntry,
    ]);
  });

  it("surfaces a dice expression that rolls to a non-positive total as unresolved, not a silent drop (#487)", () => {
    // "1d4-10" at its maximum roll (4) totals -6; the entry hit but can't produce
    // a positive quantity, so it is now reported as unresolved rather than dropped.
    const item = makeItem({ id: "arrow", name: "Arrow" });
    const entry = makeLootEntry({ id: "e1", drop_chance: 100, type: "item", item_id: "arrow", dice: "1d4-10" });
    stubRandom([randAt(4, 4)]);
    const result = rollLootTable(makeLootTable([entry]), new Map([["arrow", item]]));
    expect(result).toEqual([
      { type: "unresolved", entry_id: "e1", reason: "non_positive_quantity", wanted: "Arrow", notes: null } satisfies RolledUnresolvedEntry,
    ]);
  });
});

// ── currency entries ─────────────────────────────────────────────────────────

describe("rollLootTable — currency entries", () => {
  it("passes coin fields through as-is, defaulting unset coins to 0, without rolling a quantity", () => {
    const entry = makeLootEntry({
      id: "e1",
      drop_chance: 100,
      type: "currency",
      currency_label: "Belt pouch",
      coins: { gp: 15, sp: 3 },
    });
    stubRandom([]); // currency entries never consume a random for quantity
    const result = rollLootTable(makeLootTable([entry]), new Map());
    expect(result).toEqual([
      {
        type: "currency",
        entry_id: "e1",
        currency_label: "Belt pouch",
        coins: { gp: 15, sp: 3 },
        notes: null,
      } satisfies RolledCurrencyEntry,
    ]);
  });
});

describe("rollLootTable — currency coins", () => {
  it("carries a non-5e campaign's coins through untouched", () => {
    const dollars = makeLootEntry({ id: "e1", type: "currency", coins: { dollar: 2, cent: 40 } });
    const [a] = rollUnder(makeLootTable([dollars]), new Map(), DOLLARS);
    expect(a).toMatchObject({ coins: { dollar: 2, cent: 40 } });
  });

  it("rolls no gp from a 5e table under a {dollar, cent} currency, and keeps the coins it can (a chest atom would credit an unknown key)", () => {
    const fiveE = makeLootEntry({ id: "e1", type: "currency", coins: { gp: 50 } });
    const mixed = makeLootEntry({ id: "e2", type: "currency", coins: { gp: 5, cent: 7 } });
    const result = rollUnder(makeLootTable([fiveE, mixed]), new Map(), DOLLARS);
    expect(result).toEqual([expect.objectContaining({ entry_id: "e2", coins: { cent: 7 } })]);
  });

  it("does not roll an empty purse for an entry that holds no coins", () => {
    const bare = makeLootEntry({ id: "e1", type: "currency" });
    expect(rollUnder(makeLootTable([bare]), new Map(), DOLLARS)).toEqual([]);
  });
});

describe("knownCoins", () => {
  it("drops unknown keys and non-positive counts", () => {
    expect(knownCoins({ gp: 1, dollar: 3, cent: 0, other: -2 }, DOLLARS)).toEqual({ dollar: 3 });
  });
});

// ── "random" entries — vault pool pick ────────────────────────────────────────

describe("rollLootTable — random (pool-pick) entries", () => {
  it("filters the vault pool by rarity", () => {
    const rareA = makeItem({ id: "rare-a", rarity: "rare", item_type: "potion" });
    const rareB = makeItem({ id: "rare-b", rarity: "rare", item_type: "scroll" });
    const common = makeItem({ id: "common-c", rarity: "common", item_type: "potion" });
    const itemsById = new Map([
      [rareA.id, rareA],
      [rareB.id, rareB],
      [common.id, common],
    ]);
    const entry = makeLootEntry({ id: "e1", drop_chance: 100, type: "random", rarity: "rare", fixed_qty: 1 });
    // pool = [rareA, rareB] (Map insertion order); pick index 1 → rareB
    stubRandom([poolIndex(1, 2)]);
    const result = rollLootTable(makeLootTable([entry]), itemsById);
    expect((result[0] as RolledItemEntry).item_id).toBe("rare-b");
  });

  it("further narrows the pool by item_type_filter", () => {
    const rarePotion = makeItem({ id: "rare-potion", rarity: "rare", item_type: "potion" });
    const rareScroll = makeItem({ id: "rare-scroll", rarity: "rare", item_type: "scroll" });
    // The scroll comes first, so an unfiltered pool would pick it at index 0.
    const itemsById = new Map([
      [rareScroll.id, rareScroll],
      [rarePotion.id, rarePotion],
    ]);
    const entry = makeLootEntry({
      id: "e1",
      drop_chance: 100,
      type: "random",
      rarity: "rare",
      item_type_filter: "potion",
      fixed_qty: 1,
    });
    // pool = [rarePotion] only; single-element pick.
    stubRandom([poolIndex(0, 1)]);
    const result = rollLootTable(makeLootTable([entry]), itemsById);
    expect((result[0] as RolledItemEntry).item_id).toBe("rare-potion");
  });

  it("resolves into an item-shaped result even though the entry's own type is 'random'", () => {
    const rareItem = makeItem({ id: "rare-a", rarity: "rare", name: "Wand of Wonder", image_url: "wand.webp" });
    const itemsById = new Map([[rareItem.id, rareItem]]);
    const entry = makeLootEntry({ id: "e1", drop_chance: 100, type: "random", rarity: "rare", fixed_qty: 2, notes: "flavor text" });
    stubRandom([poolIndex(0, 1)]);
    const result = rollLootTable(makeLootTable([entry]), itemsById);
    expect(result).toEqual([
      {
        type: "item",
        entry_id: "e1",
        item_id: "rare-a",
        item_name: "Wand of Wonder",
        item_image_url: "wand.webp",
        qty: 2,
        notes: "flavor text",
      } satisfies RolledItemEntry,
    ]);
  });

  it("surfaces an empty candidate pool as unresolved 'no_matching_items', not a silent drop (#487)", () => {
    const commonItem = makeItem({ id: "common-a", rarity: "common" });
    const itemsById = new Map([[commonItem.id, commonItem]]);
    const entry = makeLootEntry({ id: "e1", drop_chance: 100, type: "random", rarity: "artifact", fixed_qty: 1 });
    // pool is empty before any random call is made — the pick and qty roll never happen.
    stubRandom([]);
    const result = rollLootTable(makeLootTable([entry]), itemsById);
    expect(result).toHaveLength(1);
    const u = result[0] as RolledUnresolvedEntry;
    expect(u.type).toBe("unresolved");
    expect(u.reason).toBe("no_matching_items");
    expect(u.entry_id).toBe("e1");
    expect(u.wanted).toBeTruthy(); // a human label of what it wanted (e.g. "Artifact item")
  });
});

// ── item entries referencing a deleted/missing vault item ────────────────────

describe("rollLootTable — dangling item references", () => {
  it("surfaces an item entry whose item_id is absent as unresolved 'item_deleted', not a silent drop (#487)", () => {
    const entry = makeLootEntry({ id: "e1", drop_chance: 100, type: "item", item_id: "deleted-item", fixed_qty: 1 });
    stubRandom([]);
    const result = rollLootTable(makeLootTable([entry]), new Map());
    expect(result).toHaveLength(1);
    const u = result[0] as RolledUnresolvedEntry;
    expect(u.type).toBe("unresolved");
    expect(u.reason).toBe("item_deleted");
    expect(u.entry_id).toBe("e1");
    expect(u.wanted).toBe("A removed item");
  });

  it("names the removed item from the entry's own note when it has one", () => {
    const entry = makeLootEntry({ id: "e1", type: "item", item_id: "deleted-item", notes: "  Ruby ring  " });
    expect((rollLootTable(makeLootTable([entry]), new Map())[0] as RolledUnresolvedEntry).wanted).toBe("Ruby ring");
  });
});

describe("rollLootTable — entries on bases (#1359)", () => {
  const flame = makeItem({
    id: "srd_flame_tongue",
    name: "Flame Tongue",
    rarity: "rare",
    bases: { items: [{ item: "srd_longsword" }, { item: "srd_greatsword", image_url: "great.webp" }] },
  });
  const pool = new Map<string, LootPoolItem>([
    ["srd_flame_tongue", flame],
    ["srd_longsword", makeItem({ id: "srd_longsword", name: "Longsword", rarity: "mundane" })],
    ["srd_greatsword", makeItem({ id: "srd_greatsword", name: "Greatsword", rarity: "mundane" })],
  ]);

  it("rolls a random base for an entry with bases and names the drop on it", () => {
    // Fails on a drop of the bare entry (the chest would hold something no row can store).
    const entry = makeLootEntry({ id: "e1", type: "item", item_id: "srd_flame_tongue", fixed_qty: 1 });
    const [drop] = rollUnder(makeLootTable([entry]), pool, DND5E_CURRENCY, () => 0.9) as RolledItemEntry[];
    expect(drop.item_id).toBe("srd_flame_tongue@srd_greatsword");
    expect(drop.item_name).toBe("Flame Tongue (Greatsword)");
    expect(drop.item_image_url).toBe("great.webp");
  });

  it("rebases the rolled drops of one reference and nothing else", () => {
    // Fails on a change of base that leaves the roll as it was, or moves a different item's drops too.
    const rolled = [
      { type: "item", entry_id: "a", item_id: "srd_flame_tongue@srd_longsword", item_name: "x", item_image_url: null, qty: 1 },
      { type: "item", entry_id: "b", item_id: "srd_rope", item_name: "Rope", item_image_url: null, qty: 1 },
    ] as RolledLootEntry[];
    const next = rebaseRolled(rolled, "srd_flame_tongue@srd_longsword", "srd_flame_tongue@srd_greatsword");
    expect(next.map((e) => e.type === "item" && e.item_id)).toEqual(["srd_flame_tongue@srd_greatsword", "srd_rope"]);
  });

  it("keeps the base a table names", () => {
    // Fails on a roll that re-randomises a base the DM chose in the table.
    const entry = makeLootEntry({ id: "e1", type: "item", item_id: "srd_flame_tongue@srd_longsword", fixed_qty: 1 });
    const [drop] = rollUnder(makeLootTable([entry]), pool, DND5E_CURRENCY, () => 0.9) as RolledItemEntry[];
    expect(drop.item_id).toBe("srd_flame_tongue@srd_longsword");
    expect(drop.item_name).toBe("Flame Tongue (Longsword)");
  });

  it("gives a random-rarity pick a base too, and never counts a composed item twice", () => {
    // Fails on a pool that holds the entry and its composed twin (a doubled chance) or a pick left without a base.
    const withComposed = new Map(pool).set("srd_flame_tongue@srd_longsword", { ...flame, id: "srd_flame_tongue@srd_longsword" });
    const entry = makeLootEntry({ id: "e1", type: "random", rarity: "rare", fixed_qty: 1 });
    const [drop] = rollUnder(makeLootTable([entry]), withComposed, DND5E_CURRENCY, () => 0.99) as RolledItemEntry[];
    expect(drop.item_id).toBe("srd_flame_tongue@srd_greatsword");
  });
});

// ── misc ───────────────────────────────────────────────────────────────────

describe("rollLootTable — misc", () => {
  it("returns an empty array for a table with no entries", () => {
    stubRandom([]);
    const result = rollLootTable(makeLootTable([]), new Map());
    expect(result).toEqual([]);
  });

  it("treats an entry with no explicit type as an item entry", () => {
    const item = makeItem({ id: "sword", name: "Legacy Sword" });
    const entry = makeLootEntry({ id: "e1", drop_chance: 100, item_id: "sword", fixed_qty: 1 });
    expect(entry.type).toBeUndefined();
    stubRandom([]);
    const result = rollLootTable(makeLootTable([entry]), new Map([["sword", item]]));
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("item");
    expect((result[0] as RolledItemEntry).item_name).toBe("Legacy Sword");
  });
});

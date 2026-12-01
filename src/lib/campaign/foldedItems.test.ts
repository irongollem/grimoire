import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));

import { FOLDED_ITEMS, FOLDED_WITHOUT_BASE } from "./foldedItems.data";
import { upgradeFoldedItems } from "./foldedItems";

const OLD = "srd_srd_flame_tongue_longsword";
const ON = { library_item_id: "srd_srd_flame_tongue", base_library_item_id: "srd_srd_longsword" };

describe("upgradeFoldedItems", () => {
  beforeEach(() => fake.reset());

  // Bug: an id the migration folds that a restore does not know, so the whole file fails on a foreign key.
  it("knows every row the migration folded", () => {
    const sql = readFileSync("supabase/migrations/20261201121717_fold_item_families.sql", "utf8");
    expect(FOLDED_ITEMS).toBe(sql.split("$map$")[1]);
    expect([...sql.matchAll(/^ {2}\('(\w+)', .*, false\)[,;]$/gm)].map((m) => m[1])).toEqual([...FOLDED_WITHOUT_BASE]);
  });

  // Bug: a backup with a folded magic item in it did not restore at all.
  it("turns a held row into its entry on its base, and leaves every other row as it is", async () => {
    const file = { party_inventory: [{ id: "a", library_item_id: OLD }, { id: "b", library_item_id: "srd_srd_rope" }, { id: "c", item_id: OLD.length }] };
    expect(await upgradeFoldedItems(file)).toEqual({ party_inventory: [{ id: "a", ...ON }, file.party_inventory[1], file.party_inventory[2]] });
    expect(file.party_inventory[0]).toEqual({ id: "a", library_item_id: OLD });
  });

  it("turns a key that says it has no base, whichever comes first", async () => {
    const row = { base_library_item_id: null, library_item_id: OLD };
    expect(await upgradeFoldedItems([row, { library_item_id: OLD, base_library_item_id: null }])).toEqual([ON, ON]);
  });

  // Bug: an encounter's loot and a loot table kept an id nothing answers to.
  it("turns an id inside a list or a document into the reference, and a mastery into the kind of weapon", async () => {
    const file = { encounters: [{ item_ids: [OLD, "x"] }], loot_tables: [{ entries: [{ item_id: OLD }] }], party_members: [{ weapon_masteries: [OLD, "srd_srd_longsword"] }] };
    expect(await upgradeFoldedItems(file)).toEqual({
      encounters: [{ item_ids: ["srd_srd_flame_tongue@srd_srd_longsword", "x"] }],
      loot_tables: [{ entries: [{ item_id: "srd_srd_flame_tongue@srd_srd_longsword" }] }],
      party_members: [{ weapon_masteries: ["srd_srd_longsword"] }],
    });
  });

  it("names no base for an entry that comes on none", async () => {
    expect(await upgradeFoldedItems([{ library_item_id: "srd_vom_ghost_barding_breastplate" }])).toEqual([{ library_item_id: "srd_vom_ghost_barding" }]);
  });

  // Bug: an entry that gained bases since the file was written is refused for having none; an ingredient's open base was closed.
  it("gives a held entry that has gained bases one of them, and leaves an ingredient open", async () => {
    fake.seed("library_items", [{ id: "srd_vom_mordant_blade", bases: { items: [{ item: "srd_srd_whip" }] } }]);
    const row = { library_item_id: "srd_vom_mordant_blade" };
    expect(await upgradeFoldedItems({ npc_inventory: [row], crafting_recipe_ingredients: [row] })).toEqual({
      npc_inventory: [{ ...row, base_library_item_id: "srd_srd_whip" }],
      crafting_recipe_ingredients: [row],
    });
  });
});

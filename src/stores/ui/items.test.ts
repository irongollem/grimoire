import { describe, it, expect, beforeEach } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useItemsUiStore } from "./items";

describe("useItemsUiStore loot table filters", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("reports active for a search or a tier alone, and reset clears both", () => {
    const ui = useItemsUiStore();
    expect(ui.lootTablesHasActive).toBe(false);
    ui.lootTablesTierFilter = "tier1";
    expect(ui.lootTablesHasActive).toBe(true);
    ui.lootTablesSearch = "hoard";
    ui.resetLootTables();
    expect(ui.lootTablesSearch).toBe("");
    expect(ui.lootTablesTierFilter).toBe("");
    expect(ui.lootTablesHasActive).toBe(false);
    ui.lootTablesSearch = "x";
    expect(ui.lootTablesHasActive).toBe(true);
  });

  it("does not touch the item filters", () => {
    const ui = useItemsUiStore();
    ui.vaultSearch = "sword";
    ui.resetLootTables();
    expect(ui.vaultSearch).toBe("sword");
  });
});

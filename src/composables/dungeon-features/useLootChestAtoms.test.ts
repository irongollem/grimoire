import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import { useLootChestAtoms } from "./useLootChestAtoms";
import type { RolledLootEntry } from "@/lib/dungeon-features/lootTableRoll";

const read = vi.hoisted(() => ({ ids: [] as unknown[] }));

vi.mock("@/composables/currency/useCurrency", () => ({
  useCurrency: () => ({ currency: { value: { denominations: [{ key: "gp" }, { key: "sp" }] } } }),
}));

vi.mock("@/composables/items/useItemsByIds", () => ({
  useItemsByIds: (ids: { value: readonly string[] }) => {
    read.ids.push(ids.value);
    return {
      data: {
        value: new Map<string, object>([
          ["chest", { id: "chest", rarity: "common", tags: ["container"] }],
          ["amulet", { id: "amulet", rarity: "rare", tags: [], mundane_image_url: "/amulet-plain.webp" }],
          ["blank", { id: "blank", rarity: "rare", tags: [], mundane_image_url: null }],
          ["rope", { id: "rope", rarity: "mundane", tags: [], mundane_image_url: null }],
        ]),
      },
      isLoading: { value: false },
    };
  },
}));

const item = (item_id: string, qty: number): RolledLootEntry => ({
  type: "item", entry_id: "e", item_id, item_name: item_id, item_image_url: null, qty, notes: null,
});

describe("useLootChestAtoms", () => {
  it("reads only the rolled ids and flags containers from the full row", () => {
    const rolled = ref<RolledLootEntry[]>([item("chest", 2), item("rope", 1)]);
    const { atoms } = useLootChestAtoms(rolled);
    expect(read.ids[0]).toEqual(["chest", "rope"]);
    expect(atoms.value).toHaveLength(3);
    expect(atoms.value[0]).toMatchObject({ item_id: "chest", item_rarity: "common", item_is_container: true });
    expect(atoms.value[2]).toMatchObject({ item_id: "rope", item_rarity: "mundane", item_is_container: false });
  });

  it("makes an atom of a currency drop and none of an unresolved hit", () => {
    const currency: RolledLootEntry = { type: "currency", entry_id: "c", currency_label: "Purse", coins: { gp: 12, sp: 3 }, notes: null };
    const missed: RolledLootEntry = { type: "unresolved", entry_id: "u", reason: "item_deleted", wanted: "Old Blade", notes: null };
    const { atoms } = useLootChestAtoms(ref<RolledLootEntry[]>([currency, missed]));
    expect(atoms.value).toHaveLength(1);
    expect(atoms.value[0]).toMatchObject({ type: "currency", currency_label: "Purse", coins: { gp: 12, sp: 3 } });
  });

  it("makes no atom of coins the campaign lacks, and keeps the ones it has (the claim would credit an unknown key)", () => {
    const foreign: RolledLootEntry = { type: "currency", entry_id: "f", currency_label: null, coins: { crown: 4 }, notes: null };
    const mixed: RolledLootEntry = { type: "currency", entry_id: "m", currency_label: null, coins: { crown: 4, sp: 2 }, notes: null };
    const { atoms } = useLootChestAtoms(ref<RolledLootEntry[]>([foreign, mixed]));
    expect(atoms.value).toHaveLength(1);
    expect(atoms.value[0]).toMatchObject({ coins: { sp: 2 } });
  });
});

describe("useLootChestAtoms pictures", () => {
  // Bug caught: a chest showing the true picture of an item that arrives unidentified.
  it("puts the mundane art on an item that will arrive unidentified, and the true art on a mundane one", () => {
    const rolled: RolledLootEntry[] = ["amulet", "blank", "rope"].map((id) => ({ ...item(id, 1), item_image_url: `/${id}-true.webp` }) as RolledLootEntry);
    const { atoms } = useLootChestAtoms(ref(rolled));
    expect(atoms.value.map((a) => a.item_image_url)).toEqual(["/amulet-plain.webp", null, "/rope-true.webp"]);
  });
});

import { defineComponent, h } from "vue";
import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import type { Item } from "@/types/item.types";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: { ...fake.client, from: fake.client.from, functions: { invoke: () => Promise.resolve({ data: null, error: null }) } }, getCurrentUser: () => ({ id: "dm-1" }) }));
vi.mock("@/aiTable/public/table", () => ({ useTableUiStore: () => ({}) }));

import { useCustomizeLibraryItem } from "@/composables/items/useItems";

function customize(): (item: Item) => Promise<Item> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let out!: (item: Item) => Promise<Item>;
  mount(
    defineComponent({ setup() { out = useCustomizeLibraryItem().customizeLibraryItem; return () => h("div"); } }),
    { global: { plugins: [[VueQueryPlugin, { queryClient }]] } },
  );
  return out;
}

beforeEach(() => fake.reset());

describe("customizeLibraryItem", () => {
  it("carries the worn slot and the ration fact into the DM's copy (a customised Boots lost its slot, a Hardtack stopped feeding the road)", async () => {
    const library = {
      id: "srd_boots", name: "Boots of Speed", item_type: "wondrous_item", tags: [], properties: [],
      source_document_key: "srd-2024", source_record_key: "boots", worn_slot: "feet", is_ration: true,
    } as unknown as Item;
    await customize()(library);
    expect(fake.rows("items")[0]).toMatchObject({ user_id: "dm-1", worn_slot: "feet", is_ration: true });
  });
});

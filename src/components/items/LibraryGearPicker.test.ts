import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import LibraryGearPicker from "./LibraryGearPicker.vue";

vi.mock("@/composables/items/useItemIndex", () => ({
  useLibraryItemIndex: () => ({ data: ref([
    { id: "old", name: "Old map", is_shared: true },
    { id: "pack", name: "Travelling pack", is_shared: true, item_type: "pack" },
    { id: "service", name: "Board", is_shared: true, item_type: "service" },
    { id: "based", name: "Enchanted", is_shared: true, bases: { items: [{ item: "staff" }] } },
    { id: "rope", name: "Rope", is_shared: true },
  ]) }),
}));
vi.mock("@/composables/items/useItemsByIds", () => ({
  useItemsByIds: () => ({ data: ref(new Map([["old", { name: "Old map" }], ["rope", { name: "Rope" }]])) }),
}));

function picker(excludePacks: boolean) {
  return mount(LibraryGearPicker, {
    props: { modelValue: [{ library_item_id: "old", quantity: 3 }], excludePacks },
    global: { stubs: { teleport: true }, directives: { noPwm: {} } },
  });
}

describe("LibraryGearPicker", () => {
  it("offers a pack for a background, but excludes nested packs, services, base choices and duplicate items from pack contents", async () => {
    const bg = picker(false);
    await bg.get("input[data-field=combobox]").trigger("focus");
    expect(bg.findAll("[data-slip] li").map((row) => row.text())).toEqual(["Travelling pack", "Rope"]);
    const pack = picker(true);
    await pack.get("input[data-field=combobox]").trigger("focus");
    expect(pack.findAll("[data-slip] li").map((row) => row.text())).toEqual(["Rope"]);
    await pack.get("[data-slip] li").trigger("mousedown");
    expect(pack.emitted("update:modelValue")?.at(-1)?.[0]).toEqual([
      { library_item_id: "old", quantity: 3 }, { library_item_id: "rope", quantity: 1 },
    ]);
  });

  it("edits a saved item by ID and rejects invalid stack sizes", async () => {
    const w = picker(false);
    const input = w.get("input[aria-label='Quantity of Old map']");
    for (const n of ["", "0", "1.5"]) {
      await input.setValue(n);
      expect((input.element as HTMLInputElement).value).toBe("3");
    }
    await input.setValue("1");
    expect(w.emitted("update:modelValue")).toEqual([[[{ library_item_id: "old", quantity: 1 }]]]);
    await w.get("[aria-label='Remove Old map']").trigger("click");
    expect(w.emitted("update:modelValue")?.at(-1)?.[0]).toEqual([]);
  });
});

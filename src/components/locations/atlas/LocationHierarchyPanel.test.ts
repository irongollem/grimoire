import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import LocationHierarchyPanel from "./LocationHierarchyPanel.vue";
import type { LocationSummary } from "@/types/location.types";

vi.mock("@/composables/locations/useLocations", () => ({
  useLocations: () => ({ data: ref([]), isLoading: ref(false) }),
  useUpdateLocation: () => ({ mutateAsync: vi.fn() }),
}));

const places = [
  { id: "ten", name: "Ten-Towns", parent_id: null, location_type: "region" },
  { id: "bryn", name: "Bryn Shander", parent_id: "ten", location_type: "town" },
  { id: "inn", name: "Northlook", parent_id: null, location_type: "inn" },
] as unknown as LocationSummary[];

function mountPanel() {
  return mount(LocationHierarchyPanel, {
    props: { locationId: "bryn", parentId: "ten", parentOptions: places, allLocations: places, relatedLocationIds: [] },
    global: { stubs: { ChildBatchReview: true, EntityCombobox: true, RouterLink: true } },
  });
}
const childBox = (w: ReturnType<typeof mountPanel>) => w.get('input[placeholder="Add child…"]');

describe("LocationHierarchyPanel — adding children", () => {
  // Bug caught: Ten-Towns was offered as a child of Bryn Shander, and picking it made a loop with no way out.
  it("never offers the place's own ancestor as a child", async () => {
    const w = mountPanel();
    await childBox(w).trigger("focus");
    const offered = w.findAll("button").map((b) => b.text());
    expect(offered.some((t) => t.includes("Northlook"))).toBe(true);
    expect(offered.some((t) => t.includes("Ten-Towns"))).toBe(false);
  });

  // Bug caught: several names went to the one-at-a-time search, which can only create the first.
  it("reviews a comma list as a batch instead of searching it", async () => {
    const w = mountPanel();
    await childBox(w).trigger("focus");
    await childBox(w).setValue("Town Hall, Stables");
    expect(w.findComponent({ name: "ChildBatchReview" }).props("plans")).toHaveLength(2);
    expect(w.findAll("button").some((b) => b.text().startsWith("Create"))).toBe(false);
  });
});

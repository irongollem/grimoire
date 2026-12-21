// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import AtlasTreeRow from "./AtlasTreeRow.vue";
import type { AtlasRow } from "@/lib/locations/tree";
import type { LocationSummary } from "@/types/location.types";

vi.mock("@/composables/locations/useLocations", () => ({ usePrefetchLocation: () => vi.fn() }));

const rowOf = (id: string, map_url: string | null = null): AtlasRow => ({
  loc: { id, name: id, location_type: "district", is_battle_map: false, map_url, map_layer_url: null, grid_calibration: null, plan_size: null } as unknown as LocationSummary,
  depth: 0,
  hasChildren: false,
  descendantCount: 0,
});

const mountRow = (row: AtlasRow, windowIds: string[]) =>
  mount(AtlasTreeRow, { props: { row, expanded: false, selected: false, outOfEra: false, windowIds: new Set(windowIds) } });

describe("AtlasTreeRow map icon", () => {
  // Bug: the icon tested only the uploaded picture, so a window place (a district cut from its town) had none.
  it("shows for a window place, and for an uploaded map, not for a place borrowing its parent's", () => {
    expect(mountRow(rowOf("quays"), ["quays"]).find('[aria-label="quays has a map"]').exists()).toBe(true);
    expect(mountRow(rowOf("cellar", "c.webp"), []).find('[aria-label="cellar has a map"]').exists()).toBe(true);
    expect(mountRow(rowOf("inn"), ["quays"]).find('[aria-label="inn has a map"]').exists()).toBe(false);
  });
});

describe("AtlasTreeRow party chip", () => {
  const chip = (id: string, partyPlaceId?: string | null) =>
    mount(AtlasTreeRow, { props: { row: rowOf(id), expanded: false, selected: false, outOfEra: false, windowIds: new Set<string>(), partyPlaceId } })
      .find('[data-testid="tree-party-chip"]');

  // Bug: the chip on every row (id test dropped), or on none (the prop ignored); a tree with no party (player side) must show none.
  it("shows only on the row of the party's place", () => {
    expect(chip("redbrook", "redbrook").exists()).toBe(true);
    expect(chip("mill", "redbrook").exists()).toBe(false);
    expect(chip("redbrook", null).exists()).toBe(false);
    expect(chip("redbrook").exists()).toBe(false);
  });
});

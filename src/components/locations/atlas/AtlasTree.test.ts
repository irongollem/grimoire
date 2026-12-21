// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import AtlasTree from "./AtlasTree.vue";
import { buildAtlasIndex } from "@/lib/locations/tree";
import type { LocationSummary } from "@/types/location.types";

vi.mock("@/composables/locations/useLocations", () => ({ usePrefetchLocation: () => vi.fn() }));
vi.mock("@/composables/locations/useWindowPlaceIds", () => ({ useWindowPlaceIds: () => new Set<string>() }));

const place = (id: string, parent_id: string | null = null) =>
  ({ id, name: id, parent_id, location_type: "town", tags: [], sort_order: null, is_battle_map: false, map_url: null, map_layer_url: null, grid_calibration: null, plan_size: null }) as unknown as LocationSummary;

describe("AtlasTree party chip", () => {
  const places = [place("redbrook"), place("mill", "redbrook")];
  const mountTree = (isFiltered: boolean, partyPlaceId: string | null) =>
    mount(AtlasTree, {
      props: {
        index: buildAtlasIndex(places), expanded: new Set(["redbrook"]), selectedId: null, matches: places, isFiltered,
        totalCount: places.length, todayYear: 1491, partyPlaceId,
      },
    });

  // Bug: the id handed to only one of the two row lists, so the chip vanished while searching (or in the tree).
  it("hands the party's place to the rows of the tree and of a search", () => {
    for (const isFiltered of [false, true]) {
      const chips = mountTree(isFiltered, "mill").findAll('[data-testid="tree-party-chip"]');
      expect(chips).toHaveLength(1);
      expect(chips[0]?.element.closest("li")?.textContent).toContain("mill");
    }
  });
});

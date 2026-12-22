// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { effectScope, ref } from "vue";
import { useSiteMapLayers } from "./useSiteMapLayers";
import type { LocationMapRegion } from "@/types/locationMapRegion.types";

vi.mock("@/composables/locations/useSiteDoors", () => ({ useSiteDoors: () => ({ data: ref([]) }) }));
vi.mock("@/composables/locations/useSitePrepared", () => ({
  useSitePrepared: () => ({ marks: ref([]), counts: ref({}) }),
}));
vi.mock("@/composables/locations/useLocationState", () => ({
  useLocationStateForRooms: () => ({ stateOf: () => undefined }),
}));

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});

describe("useSiteMapLayers", () => {
  // Bug: the Show button's counts taking every region for a zone, or losing the rooms.
  it("counts the plan's spaces, and only zones among the regions", () => {
    const spaces = [
      { id: "r1", name: "Nave", location_type: "room" as const },
      { id: "r2", name: "Crypt", location_type: "room" as const },
    ];
    const region = (id: string, region_role: "space" | "zone") => ({ id, region_role }) as LocationMapRegion;
    const made = effectScope().run(() =>
      useSiteMapLayers(spaces, [region("a", "space"), region("b", "zone"), region("c", "zone")]),
    )!;
    expect(made.layerCounts.value).toEqual({ spaces: 2, ways: 0, zones: 2, prepared: 0 });
  });
});

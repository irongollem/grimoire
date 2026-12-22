// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import AtlasPhoneList from "./AtlasPhoneList.vue";
import { buildAtlasIndex } from "@/lib/locations/tree";
import type { LocationSummary } from "@/types/location.types";

vi.mock("@/composables/locations/useLocations", () => ({ usePrefetchLocation: () => vi.fn() }));
vi.mock("@/composables/locations/useWindowPlaceIds", () => ({ useWindowPlaceIds: () => new Set<string>() }));

const place = (id: string, parent_id: string | null = null) =>
  ({ id, name: id, parent_id, location_type: "town", tags: [], sort_order: null, is_battle_map: false, map_url: null, map_layer_url: null, grid_calibration: null, plan_size: null }) as unknown as LocationSummary;

const kids = Array.from({ length: 10 }, (_, i) => place(`k${i}`, "redbrook"));
const places = [place("caldmark"), place("march", "caldmark"), place("redbrook", "march"), place("deep", "k0"), ...kids];

const mountList = (selectedId: string | null, over: Record<string, unknown> = {}) =>
  mount(AtlasPhoneList, {
    props: { index: buildAtlasIndex(places), selectedId, matches: [], isFiltered: false, totalCount: places.length, todayYear: 1491, ...over },
  });
const names = (w: ReturnType<typeof mountList>) => w.findAll("li").map((li) => li.get("span.truncate").text());

describe("AtlasPhoneList", () => {
  it("opens on the table's place, cut at eight with its count, and 'N more' shows the rest", async () => {
    const w = mountList("redbrook");
    expect(w.get('[data-testid="phone-list-level"]').text()).toBe("redbrook");
    expect(w.text()).toContain("11 inside"); // ten children + one grandchild
    expect(names(w)).toHaveLength(8);
    await w.get('[data-testid="phone-list-more"]').trigger("click");
    expect(names(w)).toHaveLength(10);
    expect(w.find('[data-testid="phone-list-more"]').exists()).toBe(false);
  });

  // Bug: the chevron selecting the place (closing the list) instead of going into it, or the name drilling.
  it("a chevron drills in without selecting; a name selects without drilling", async () => {
    const w = mountList("redbrook");
    await w.get('[aria-label="Show places inside k0"]').trigger("click");
    expect(w.emitted("select")).toBeUndefined();
    expect(names(w)).toEqual(["deep"]);
    await w.get("li button:not([aria-label])").trigger("click");
    expect(w.emitted("select")).toEqual([["deep"]]);
    expect(w.get('[data-testid="phone-list-level"]').text()).toBe("k0");
  });

  // Bug: Up not walking back out, or its label naming the level instead of what is above.
  it("Up names the place above, walks out, and ends at 'All places'", async () => {
    const w = mountList("redbrook");
    expect(w.get('[data-testid="phone-list-up"]').text()).toBe("march");
    expect(w.get('[data-testid="phone-list-trail"]').text()).toBe("caldmark › march › redbrook");
    await w.get('[data-testid="phone-list-up"]').trigger("click");
    await w.get('[data-testid="phone-list-up"]').trigger("click");
    expect(w.get('[data-testid="phone-list-up"]').text()).toBe("All places");
    await w.get('[data-testid="phone-list-up"]').trigger("click");
    expect(w.find('[data-testid="phone-list-up"]').exists()).toBe(false);
    expect(w.text()).toContain("All places");
    expect(names(w)).toEqual(["caldmark"]);
  });

  // Bug: levels applied to a search, hiding matches that are not in the level on screen.
  it("lists search matches flat across the tree, whatever the level", () => {
    const w = mountList("redbrook", { isFiltered: true, matches: [places[3], places[1]] });
    expect(w.find('[data-testid="phone-list"]').exists()).toBe(false);
    expect(names(w)).toEqual(["deep", "march"]);
  });
});

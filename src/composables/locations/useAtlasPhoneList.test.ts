import { describe, expect, it } from "vitest";
import { computed, nextTick, ref } from "vue";
import { useAtlasPhoneList } from "./useAtlasPhoneList";
import { buildAtlasIndex } from "@/lib/locations/tree";
import type { LocationSummary } from "@/types/location.types";

const place = (id: string, parent_id: string | null = null) =>
  ({ id, name: id, parent_id, location_type: "town", sort_order: null }) as unknown as LocationSummary;

const kids = Array.from({ length: 11 }, (_, i) => place(`k${String(i).padStart(2, "0")}`, "redbrook"));
const places = [place("caldmark"), place("march", "caldmark"), place("redbrook", "march"), ...kids, place("coast", "caldmark")];

function setup(placeId: string | null) {
  const selected = ref<string | null>(placeId);
  const index = computed(() => buildAtlasIndex(places));
  return { selected, list: useAtlasPhoneList(index, selected) };
}

describe("useAtlasPhoneList", () => {
  // Bug: the list opening on the top of the tree instead of beside the place on the table.
  it("opens on the level of the place on the table", () => {
    expect(setup("redbrook").list.level.value).toBe("redbrook");
    expect(setup("k03").list.level.value).toBe("redbrook");
  });

  // Bug: drilling changing nothing, or Up skipping a level.
  it("drills into a place and goes up one level at a time, down to the top", () => {
    const { list } = setup("redbrook");
    list.drill("k01");
    expect(list.level.value).toBe("k01");
    list.up();
    expect(list.level.value).toBe("redbrook");
    list.up();
    expect(list.level.value).toBe("march");
    list.up();
    list.up();
    expect(list.level.value).toBeNull();
    expect(list.canGoUp.value).toBe(false);
    list.up();
    expect(list.level.value).toBeNull();
  });

  // Bug: the "Up" label naming the level itself, or a stale parent after going up.
  it("names the place above as the one Up leads to; none at a root place", () => {
    const { list } = setup("redbrook");
    expect(list.parent.value?.id).toBe("march");
    list.drill("caldmark");
    expect(list.parent.value).toBeNull();
    expect(list.canGoUp.value).toBe(true);
  });

  // Bugs: the cut at eight showing nine; "N more" not opening the rest; staying open on the next level.
  it("cuts a long level at eight, opens the rest on request, and cuts the next level again", async () => {
    const { list } = setup("redbrook");
    expect(list.shown.value).toHaveLength(8);
    expect(list.more.value).toBe(3);
    list.showAll();
    expect(list.shown.value).toHaveLength(11);
    expect(list.more.value).toBe(0);
    list.drill("march");
    await nextTick();
    list.drill("redbrook");
    await nextTick();
    expect(list.shown.value).toHaveLength(8);
  });

  // Bug: the list staying on the DM's drilled level after a pick moved the table elsewhere.
  it("follows the table again when the place on the table changes", async () => {
    const { list, selected } = setup("redbrook");
    list.drill("march");
    selected.value = "coast";
    await nextTick();
    expect(list.level.value).toBe("caldmark");
  });
});

// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { buildAtlasIndex } from "@/lib/locations/tree";
import type { Location } from "@/types/location.types";

const m = vi.hoisted(() => ({ facts: {} as Record<string, boolean> }));
vi.mock("@/composables/locations/usePlaceLocationState", () => ({
  usePlaceLocationState: () => ({ stateOf: (f: string) => (f in m.facts ? { value: m.facts[f] } : undefined), isPending: ref(false) }),
}));

import AtlasPlaceSubtitle from "./AtlasPlaceSubtitle.vue";

const place = (id: string, location_type: string, parent_id: string | null, name = id) => ({ id, name, location_type, parent_id, tags: [] }) as unknown as Location;
const all = [place("march", "region", null, "The March"), place("town", "town", "march", "Redbrook"), place("keep", "dungeon", "town"), place("hall", "room", "keep", "Flooded Nave")];
const mountFor = (location: Location, props: { levels?: number | null; questCount?: number } = {}) =>
  mount(AtlasPlaceSubtitle, { props: { index: buildAtlasIndex(all), location, levels: null, questCount: 0, ...props } });

describe("AtlasPlaceSubtitle (frames 17, 18, 23, 28)", () => {
  it("says the kind and where it is, with the parent a way up", async () => {
    const w = mountFor(all[1]!);
    expect(w.text()).toBe("Town in The March");
    await w.get("button").trigger("click");
    expect(w.emitted("select")).toEqual([["march"]]);
  });

  it("adds the staged quests after a middle dot", () => {
    expect(mountFor(all[1]!, { questCount: 2 }).text()).toBe("Town in The March · 2 quests");
  });

  // Bug: a place at the top of the Atlas reading "Plane in" with nothing after it.
  it("says a place with no parent is the top of the Atlas", () => {
    expect(mountFor(all[0]!).text()).toBe("Region · top of the Atlas");
  });

  // Bug: a room's line naming its site as a link, as a building's does, when the frame gives the room its kind only.
  it("gives a room its kind and its progress, and no parent", () => {
    m.facts = { explored: true };
    const w = mountFor(all[3]!);
    expect(w.text()).toBe("Room · explored, not cleared");
    expect(w.find("button").exists()).toBe(false);
    m.facts = {};
  });

  it("does not put a building's progress in its line", () => {
    m.facts = { explored: true };
    expect(mountFor(all[2]!).text()).not.toContain("explored");
    m.facts = {};
  });
});

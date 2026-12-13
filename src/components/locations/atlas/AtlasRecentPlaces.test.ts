// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import AtlasRecentPlaces from "./AtlasRecentPlaces.vue";
import { buildAtlasIndex } from "@/lib/locations/tree";
import type { LocationSummary } from "@/types/location.types";

function place(id: string, name: string, parent_id: string | null = null): LocationSummary {
  return { id, name, parent_id, location_type: "town", tags: [], sort_order: null } as unknown as LocationSummary;
}

const index = buildAtlasIndex([place("r", "Sothery"), place("t", "Teaford", "r")]);

describe("AtlasRecentPlaces", () => {
  it("lists the places in the order given, skipping one that is gone", async () => {
    const wrapper = mount(AtlasRecentPlaces, { props: { index, ids: ["t", "deleted", "r"] } });
    const rows = wrapper.findAll("li");
    const cells = rows.map((row) => row.findAll("span").map((span) => span.text()).filter(Boolean));
    expect(cells).toEqual([
      ["Teaford", "Town", "in Sothery"],
      ["Sothery", "Town"],
    ]);

    await rows[1].find("button").trigger("click");
    expect(wrapper.emitted("select")).toEqual([["r"]]);
  });

  it("asks the DM to pick a place when nothing recent still exists", () => {
    const wrapper = mount(AtlasRecentPlaces, { props: { index, ids: ["deleted"] } });
    expect(wrapper.text()).toBe("Pick a place to see what is inside it.");
  });
});

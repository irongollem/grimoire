// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import AtlasUnplacedChips from "./AtlasUnplacedChips.vue";

const candidates = [{ id: "b", name: "Daggerford" }];
const unplaced = [{ id: "b", name: "Daggerford", location_type: "town" as const, parent_chain: ["Sword Coast"] }];

describe("AtlasUnplacedChips", () => {
  // Bug: a nested place listed with nothing to say where it sits; a picked chip that cannot be taken back.
  it("picks a place to put on the map, and takes the choice back on Cancel", async () => {
    const w = mount(AtlasUnplacedChips, {
      props: {
        candidates,
        unplaced,
        modelValue: null,
        "onUpdate:modelValue": (v: string | null) => void w.setProps({ modelValue: v }),
      },
    });
    expect(w.text()).toContain("Sword Coast");
    await w.findAll("button").find((b) => b.text().includes("Daggerford"))!.trigger("click");
    expect(w.text()).toContain("Click the map to place Daggerford");
    await w.findAll("button").find((b) => b.text() === "Cancel")!.trigger("click");
    expect(w.text()).toContain("Unplaced:");
  });
});

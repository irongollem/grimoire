// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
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
    expect(w.text()).toContain("1 not on the map");
  });

  // Bug: Place all pressed with nothing heard (the button not wired).
  it("asks to place them all from the Place all button", async () => {
    const w = mount(AtlasUnplacedChips, { props: { candidates, unplaced, modelValue: null } });
    expect(w.emitted("place-all")).toBeUndefined();
    await w.findAll("button").find((b) => b.text() === "Place all")!.trigger("click");
    expect(w.emitted("place-all")).toHaveLength(1);
  });

  // Bug: while the town's landmarks are being read a second press starts a second read.
  it("does not take another Place all press while the landmarks are being read", async () => {
    const w = mount(AtlasUnplacedChips, { props: { candidates, unplaced, modelValue: null, busy: true } });
    await w.findAll("button").find((b) => b.text().includes("Place all"))!.trigger("click");
    expect(w.emitted("place-all")).toBeUndefined();
  });

  // Bug: the Here tab's button doing nothing the DM can see: no focus on Place all, or a ring that never fades.
  it("reveal moves focus to Place all and rings the strip for a moment", async () => {
    vi.useFakeTimers();
    const w = mount(AtlasUnplacedChips, { props: { candidates, unplaced, modelValue: null }, attachTo: document.body });
    (w.vm as unknown as { reveal: () => void }).reveal();
    await w.vm.$nextTick();
    expect(document.activeElement).toBe(w.get('[data-testid="place-all"]').element);
    expect(w.get("section").classes()).toContain("ring-2");
    await vi.advanceTimersByTimeAsync(2000);
    expect(w.get("section").classes()).not.toContain("ring-2");
    w.unmount();
    vi.useRealTimers();
  });
});

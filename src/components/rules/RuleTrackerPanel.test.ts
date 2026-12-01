import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import RuleTrackerPanel from "./RuleTrackerPanel.vue";
import type { TrackerDef } from "@/types/rule.types";

const tracker: TrackerDef = {
  label: "Cold",
  type: "level",
  min: 0,
  max: 4,
  levels: [
    { value: 0, label: "Warm" },
    { value: 2, label: "Frozen", effects: [{ kind: "note", text: "Shivering" }, { kind: "speed", mode: "all", op: "add", value: [{ kind: "flat", value: -10 }] }] },
  ],
};

describe("RuleTrackerPanel", () => {
  // Bug caught: the panel kept drawing the old display-only vocabulary, so a level's real effects showed as blank lines.
  it("shows each effect of the current level as the feature editor words it, a note as its own text", async () => {
    const panel = mount(RuleTrackerPanel, { props: { tracker, value: 3 } });
    await vi.waitFor(() => expect(panel.text()).toContain("Shivering"));
    const text = panel.text();
    expect(text).toContain("Frozen");
    expect(text).toMatch(/speed/i);
  });

  it("shows no effects for a level that has none", () => {
    expect(mount(RuleTrackerPanel, { props: { tracker, value: 0 } }).text()).not.toContain("Shivering");
  });
});

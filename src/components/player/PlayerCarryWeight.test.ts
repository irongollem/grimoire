import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import PlayerCarryWeight from "./PlayerCarryWeight.vue";

const props = {
  hasMember: true,
  burdenPicture: null,
  burdenLevel: "heavily_encumbered" as const,
  carryTraitName: null,
  totalCarriedWeight: 121,
  effectiveCapacity: 180,
  carryPercent: 80,
  carryColor: "bg-tone-caution",
  encumberedThreshold: 60,
  heavyThreshold: 90,
  encumberedMarkerPct: 33.33,
  heavyMarkerPct: 66.67,
  editingCapacity: false,
  capacityDraft: "",
  hasCapacityOverride: false,
  capacityOverride: null,
};

describe("PlayerCarryWeight", () => {
  // Bug caught: the burden tier shown at a table that does not play with the Encumbrance variant, as it was before the rule gated it.
  it("shows the tier, the bands and their weights only when the table plays with Encumbrance", () => {
    const on = mount(PlayerCarryWeight, { props: { ...props, showBurden: true } });
    expect(on.text()).toContain("Heavily Encumbered");
    expect(on.text()).toContain("60 lb");
    expect(on.text()).toContain("90 lb");
    const off = mount(PlayerCarryWeight, { props: { ...props, showBurden: false } });
    expect(off.text()).not.toContain("Encumbered");
    expect(off.text()).not.toContain("60 lb");
    expect(off.text()).not.toContain("90 lb");
  });

  it("shows the weight and the capacity either way", () => {
    const off = mount(PlayerCarryWeight, { props: { ...props, showBurden: false } });
    expect(off.text()).toContain("121 lb");
    expect(off.text()).toContain("180 lb");
  });
});

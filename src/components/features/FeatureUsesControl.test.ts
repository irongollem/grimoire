import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import FeatureUsesControl from "@/components/features/FeatureUsesControl.vue";
import UsePips from "@/components/common/controls/UsePips.vue";

const base = { label: "Rage", remaining: 2, max: 3, recharge: "long" as const, pool: false };

describe("FeatureUsesControl", () => {
  // Bug caught: a count of 7 or a points pool drawn as a row of rings too long to read, or 6 falling back to the number.
  it.each([
    [6, false, true],
    [7, false, false],
    [5, true, false],
  ])("draws a count of %i (pool: %s) as pips: %s", (max, pool, pips) => {
    const w = mount(FeatureUsesControl, { props: { ...base, max, pool } });
    expect(w.findComponent(UsePips).exists()).toBe(pips);
  });

  // Bug caught: a tap on a filled pip restored, or an empty one spent, because the two directions were crossed.
  it("spends from a filled pip and restores from an empty one, by the number of rings crossed", async () => {
    const w = mount(FeatureUsesControl, { props: base });
    await w.get('button[aria-label="Rage: spend use 1"]').trigger("click");
    expect(w.emitted("spend")).toEqual([[2]]);
    expect(w.emitted("restore")).toBeUndefined();
    await w.get('button[aria-label="Rage: restore use 3"]').trigger("click");
    expect(w.emitted("restore")).toEqual([[1]]);
    expect(w.emitted("spend")).toHaveLength(1);
  });

  // Bug caught: the read-only sheet drew tappable pips.
  it("has no buttons when read only", () => {
    expect(mount(FeatureUsesControl, { props: { ...base, readonly: true } }).findAll("button")).toHaveLength(0);
  });

  // Bug caught: the Hearth row said "long rest" in its caption and again in a chip beside the pips.
  it("drops the recharge chip when bare", () => {
    expect(mount(FeatureUsesControl, { props: base }).text()).toContain("Long rest");
    expect(mount(FeatureUsesControl, { props: { ...base, bare: true } }).text()).not.toContain("Long rest");
  });
});

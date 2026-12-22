import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import SiteReadinessMeter from "./SiteReadinessMeter.vue";
import type { SiteReadiness } from "@/lib/locations/siteReadiness";

const base: SiteReadiness = {
  mapped: true, calibrated: false, traced: true, bound: true, waysOut: true,
  unboundSpaces: 0, untracedSpaces: 0, oneSidedWays: 0, caption: null,
};

const chips = (w: ReturnType<typeof mount>) => w.findAll("[aria-hidden='true']");

describe("SiteReadinessMeter", () => {
  // #1125 frame 08 calls it the grid; the meter must say the same word.
  it("names the missing grid as 'Grid', not 'Calibrated'", () => {
    const w = mount(SiteReadinessMeter, { props: { readiness: base } });
    expect(w.text()).toContain("Floor plan missing: Grid");
    expect(w.text()).not.toContain("Calibrated");
  });

  // Bug: the restyle drawing every chip alike, so a gap no longer shows. And a chip is not a button (design 13).
  it("draws five chips, only the missing one in the caution tone, none pressable", () => {
    const w = mount(SiteReadinessMeter, { props: { readiness: base } });
    expect(chips(w).map((c) => c.text())).toEqual(["Mapped", "Grid", "Traced", "Bound", "Ways out"]);
    expect(chips(w).filter((c) => c.classes().includes("text-ink-caution")).map((c) => c.text())).toEqual(["Grid"]);
    expect(w.find("button").exists()).toBe(false);
  });
});

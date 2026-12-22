import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import LandMapPanel from "@/mapwright/components/LandMapPanel.vue";
import { rolledLand } from "@/mapwright/lib/land/landKit";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import type { LandMapRecipe } from "@/mapwright/public/landRecipe";

vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/useBreakpoint")>()),
  useIsMobile: () => ref(false),
}));

const base: LandMapRecipe = {
  maker: "land",
  hand: "quill",
  paint: "watercolour",
  mood: DEFAULT_MOOD,
  culture: "human",
  zoning: "edges",
  decline: "none",
  land: rolledLand(),
};

const panel = (over: Partial<LandMapRecipe> = {}, land: Partial<LandMapRecipe["land"]> = {}, slots = {}) =>
  mount(LandMapPanel, { props: { recipe: { ...base, ...over, land: { ...base.land, ...land } }, units: "feet" }, slots });
const labels = (w: ReturnType<typeof panel>) => w.findAll("label, span.text-label-lg").map((l) => l.text());
const terrain = (w: ReturnType<typeof panel>) => w.findAll("button").find((b) => b.text() === "Terrain")!;

describe("LandMapPanel", () => {
  it("offers every control: the mass, Settled, Terrain's four, Realms, Borders and the fall", () => {
    // Bug: a slider rolled into the recipe and never given a control.
    const w = panel();
    for (const label of ["Land mass", "Settled", "Broken up", "Rugged", "Wet", "Wooded", "Realms", "Contested", "Borders", "Decline", "Units"]) {
      expect(labels(w), label).toContain(label);
    }
    expect(w.text()).toContain("Crowded");
    expect(w.text()).toContain("Mountainous");
    expect(w.text()).toContain("Rivers and lakes");
    expect(w.text()).toContain("Forest");
  });

  it("keeps Terrain shut for a land at the middle, and open for one rolled away from it", () => {
    // Bug: Terrain always open (a screen of sliders by default), or shut on a land whose rolled values it hides.
    expect(terrain(panel()).attributes("aria-expanded")).toBe("false");
    for (const key of ["broken", "rugged", "wet", "wooded"] as const) {
      expect(terrain(panel({}, { [key]: 0.8 })).attributes("aria-expanded"), key).toBe("true");
    }
  });

  it("sends a slider by its own field, as a share", () => {
    // Bug: Wet written to `rugged`, or a percent sent where the recipe holds 0..1.
    const w = panel();
    const sliders = w.findAllComponents({ name: "RecipeSlider" });
    const wet = sliders.find((s) => s.props("label") === "Wet")!;
    wet.vm.$emit("commit", 80);
    const settled = sliders.find((s) => s.props("label") === "Settled")!;
    settled.vm.$emit("commit", 15);
    expect(w.emitted("change")).toEqual([[{ wet: 0.8 }], [{ settled: 0.15 }]]);
  });

  it("asks how contested the borders were, between Realms and Borders, as a change", () => {
    // Bug: the dial shown and not wired, wired to another field, sent as a percent or as a restyle.
    const w = panel({}, { contested: 0.25 });
    const dial = w.findAllComponents({ name: "RecipeSlider" }).find((s) => s.props("label") === "Contested")!;
    expect(dial.props("value")).toBe(25);
    dial.vm.$emit("commit", 80);
    expect(w.emitted("change")).toEqual([[{ contested: 0.8 }]]);
    expect(w.emitted("restyle")).toBeUndefined();
    const html = w.html();
    expect(html.indexOf('aria-label="Realms"')).toBeLessThan(html.indexOf("Fought over"));
    expect(html.indexOf("Fought over")).toBeLessThan(html.indexOf('aria-label="Borders"'));
  });

  it("says how many realms, as a number, and leaves the borders to their own row", async () => {
    // Bug: the Realms row still emitting the old zoning (a count sent to restyle, or a zoning sent as the count).
    const w = panel();
    const realms = w.find('[aria-label="Realms"]');
    await realms.findAll("button").find((b) => b.text() === "5")!.trigger("click");
    expect(w.emitted("change")).toEqual([[{ realms: 5 }]]);
    expect(w.emitted("restyle")).toBeUndefined();
    await w.find('[aria-label="Borders"]').findAll("button").find((b) => b.text() === "Off")!.trigger("click");
    expect(w.emitted("restyle")).toEqual([[{ zoning: "off" }]]);
    expect(w.emitted("change")).toHaveLength(1);
  });

  it("asks for a cause only once something has fallen, and sends the fall as a restyle", async () => {
    // Bug: Cause shown on a land that has not fallen; or the fall sent as a change, which regenerates the land.
    const w = panel();
    expect(labels(w)).not.toContain("Cause");
    await w.find('[aria-label="Decline"]').findAll("button").find((b) => b.text() === "Ruined")!.trigger("click");
    expect(w.emitted("restyle")).toEqual([[{ decline: "ruined" }]]);
    expect(w.emitted("change")).toBeUndefined();
    const fallen = panel({ decline: "ruined" });
    expect(labels(fallen)).toContain("Cause");
    await fallen.find('[aria-label="Cause"]').findAll("button").find((b) => b.text() === "Frost")!.trigger("click");
    expect(fallen.emitted("restyle")).toEqual([[{ declineCause: "frost" }]]);
    const frosted = panel({ decline: "ruined", declineCause: "frost" });
    await frosted.find('[aria-label="Cause"]').findAll("button").find((b) => b.text() === "None")!.trigger("click");
    expect(frosted.emitted("restyle")).toEqual([[{ declineCause: undefined }]]);
  });

  it("still offers the fall on a land with no calendar, and puts it after the year when there is one", () => {
    // Bug: the fall rendered inside the year slot, so a campaign without a current year could not reach it.
    expect(labels(panel())).toContain("Decline");
    const w = panel({}, {}, { year: '<div data-testid="year">Year</div>' });
    const html = w.html();
    expect(html.indexOf('data-testid="year"')).toBeLessThan(html.indexOf('aria-label="Decline"'));
  });

  it("shuts every control while the screen is locked", () => {
    // Bug: a change accepted while Keep is writing.
    const w = mount(LandMapPanel, { props: { recipe: base, units: "feet", disabled: true } });
    const rows = w.findAll("button").filter((b) => !["Terrain", "Look"].includes(b.text()));
    expect(rows.length).toBeGreaterThan(10);
    expect(rows.every((b) => b.attributes("disabled") !== undefined)).toBe(true);
  });

  it("uses plain words: no Generate, no AI", () => {
    // Bug: a free feature worded like a credit-costing one.
    expect(panel().text()).not.toMatch(/generate|\bAI\b/i);
  });
});

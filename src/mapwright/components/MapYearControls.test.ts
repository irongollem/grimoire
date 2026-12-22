import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import MapYearControls from "@/mapwright/components/MapYearControls.vue";
import { timelineOf } from "@/mapwright/lib/townYears";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";

const recipe = startingRecipe({ id: "p", locationType: "town", settlementAncestorType: null, climate: null, terrain: null });
const timeline = timelineOf({ today: 1492, eraStart: null, peak: 2800, founded: 1290 });

const controls = (props: Record<string, unknown> = {}) =>
  mount(MapYearControls, { props: { recipe, timeline, year: null, souls: 2800, ...props } });
const press = (wrapper: ReturnType<typeof controls>, label: string) =>
  wrapper.findAll("button").find((b) => b.text() === label)!.trigger("click");

describe("MapYearControls", () => {
  it("says the souls of the year looked at, and offers the way back (bug: today's count under an old year)", async () => {
    const wrapper = controls({ year: 1360, souls: 960 });
    expect(wrapper.text()).toContain("In 1360 about 960 souls lived here.");
    await press(wrapper, "Back to today");
    expect(wrapper.emitted("year")).toEqual([[null, "final"]]);
  });

  it("says nothing extra today, unless the town wanes and fewer live there than it houses", async () => {
    const wrapper = controls();
    expect(wrapper.text()).not.toContain("souls live");
    await wrapper.setProps({ recipe: { ...recipe, decline: "waning" } });
    expect(wrapper.text()).toContain("About 2,240 souls live here today.");
  });

  it("counts a waning year before the decline as whole, and says it had not begun (bug: a fifth lost too early)", () => {
    const wrapper = controls({ recipe: { ...recipe, decline: "waning" }, year: 1360, souls: 960 });
    expect(wrapper.text()).toContain("about 960 souls");
    expect(wrapper.text()).toContain("Not yet waning in 1360 (from 1472).");
  });

  it.each([
    ["ruined", "In 1480 the place lay in ruins, with about 1,060 souls left."],
    ["abandoned", "In 1480 the place stood abandoned, with about 220 souls left."],
  ] as const)("says how few were left in a %s year (bug: the full count in a fallen town)", (decline, line) => {
    const wrapper = controls({ recipe: { ...recipe, decline }, year: 1480 });
    expect(wrapper.text()).toContain(line);
  });

  it("says how few live in a ruin today", () => {
    expect(controls({ recipe: { ...recipe, decline: "ruined" } }).text()).toContain("About 1,060 souls live here today.");
  });

  it("says why the proposed year is the calendar's first", () => {
    const first = timelineOf({ today: 150, eraStart: null, peak: 2800 });
    expect(controls({ timeline: first }).text()).toContain("The calendar's first year.");
  });

  it("says years ago and shows no year in a young calendar (bug: a town founded in -199)", () => {
    const line = timelineOf({ today: 1, eraStart: null, peak: 2800 });
    const wrapper = controls({ recipe: { ...recipe, decline: "ruined" }, timeline: line, year: -99 });
    expect(wrapper.text()).toContain("200 years ago, founded");
    expect(wrapper.text()).toContain("Not yet ruined 100 years ago (it began 20 years ago).");
    expect(wrapper.text()).not.toMatch(/-\d/);
    expect((wrapper.get("#map-founded").element as HTMLInputElement).value).toBe("");
    expect(wrapper.getComponent({ name: "RecipeSlider" }).props("valueText")(-99)).toBe("100 years ago");
  });

  it("treats the slider at its far end as today (bug: today looked at as a past year)", async () => {
    const wrapper = controls();
    const slider = wrapper.getComponent({ name: "RecipeSlider" });
    slider.vm.$emit("commit", 1492);
    slider.vm.$emit("input", 1300);
    expect(wrapper.emitted("year")).toEqual([[null, "final"], [1300, "draft"]]);
  });

  it("keeps a typed founding year, and puts back one that is empty or after today (bug: a slider with no range)", async () => {
    const wrapper = controls();
    const box = () => wrapper.get("#map-founded");
    for (const bad of ["", "1600"]) {
      await box().setValue(bad);
      expect((box().element as HTMLInputElement).value).toBe("1290");
    }
    await box().setValue("1100");
    expect(wrapper.emitted("restyle")).toEqual([[{ founded: 1100 }]]);
  });

  it("asks since when only of a place in decline, and picks each row (bug: a row emitting the wrong patch)", async () => {
    const wrapper = controls();
    expect(wrapper.find("#map-since").exists()).toBe(false);
    await press(wrapper, "Late");
    await press(wrapper, "Ruined");
    expect(wrapper.emitted("restyle")).toEqual([[{ growth: "late" }], [{ decline: "ruined" }]]);
    await wrapper.setProps({ recipe: { ...recipe, decline: "ruined" } });
    await wrapper.get("#map-since").setValue("1400");
    expect(wrapper.emitted("restyle")?.at(-1)).toEqual([{ declineSince: 1400 }]);
  });

  it("shows the Since year actually in force, never one before the founding (bug: box says 900, screen acts on 1400)", async () => {
    const line = timelineOf({ today: 1492, eraStart: null, peak: 2800, founded: 1400, declineSince: 1000 });
    const wrapper = controls({ recipe: { ...recipe, decline: "ruined" }, timeline: line });
    const box = () => wrapper.get("#map-since");
    expect((box().element as HTMLInputElement).value).toBe("1400");
    await box().setValue("900");
    expect((box().element as HTMLInputElement).value).toBe("1400");
    expect(wrapper.emitted("restyle")).toEqual([[{ declineSince: 1400 }]]);
  });

  it("moves a Since year along when the founding passes it (bug: a stored year that is not in force)", async () => {
    const wrapper = controls({ recipe: { ...recipe, decline: "ruined", declineSince: 1300 } });
    await wrapper.get("#map-founded").setValue("1350");
    expect(wrapper.emitted("restyle")).toEqual([[{ founded: 1350, declineSince: 1350 }]]);
  });

  it("refuses a year the recipe's reader would drop (bug: a founding year lost on reload)", async () => {
    const wrapper = controls();
    await wrapper.get("#map-founded").setValue("-5000000");
    expect(wrapper.emitted("restyle")).toBeUndefined();
    expect((wrapper.get("#map-founded").element as HTMLInputElement).value).toBe("1290");
  });

  it.each([
    [1492, null],
    [1420, 1420],
  ])("keeps the year looked at inside the slider when the founding moves to %i (bug: stuck in the past)", async (founded, to) => {
    const wrapper = controls({ year: 1360 });
    await wrapper.setProps({ timeline: timelineOf({ today: 1492, eraStart: null, peak: 2800, founded }) });
    expect(wrapper.emitted("year")).toEqual([[to, "final"]]);
  });

  it.each(["1100", "1600"])("keeps the focus in Founded after Enter on %s (bug: a keyboard DM dropped to the page)", async (typed) => {
    const wrapper = mount(MapYearControls, { props: { recipe, timeline, year: null, souls: 2800 }, attachTo: document.body });
    const box = wrapper.get("#map-founded");
    (box.element as HTMLInputElement).focus();
    await box.setValue(typed);
    expect(document.activeElement).toBe(wrapper.get("#map-founded").element);
    wrapper.unmount();
  });

  it("shows the founding the recipe comes to hold (bug: a box that keeps its old year after a change elsewhere)", async () => {
    const wrapper = controls();
    await wrapper.setProps({ timeline: timelineOf({ today: 1492, eraStart: null, peak: 2800, founded: 1100 }) });
    expect((wrapper.get("#map-founded").element as HTMLInputElement).value).toBe("1100");
  });

  it("asks why only of a place in decline, and leaves no cause behind on None (bug: frost on a thriving town)", async () => {
    const wrapper = controls();
    const causes = () => wrapper.find('[aria-label="Cause"]');
    expect(causes().exists()).toBe(false);
    for (const decline of ["waning", "ruined", "abandoned"] as const) {
      await wrapper.setProps({ recipe: { ...recipe, decline } });
      expect(causes().exists()).toBe(true);
    }
    expect(causes().findAll("button").map((b) => b.text())).toEqual(["None", "Frost", "Fire", "Flood"]);
    expect(causes().get('[aria-pressed="true"]').text()).toBe("None");
    await press(wrapper, "Frost");
    await wrapper.setProps({ recipe: { ...recipe, decline: "ruined", declineCause: "frost" } });
    await causes().findAll("button")[0].trigger("click");
    expect(wrapper.emitted("restyle")).toStrictEqual([[{ declineCause: "frost" }], [{ declineCause: undefined }]]);
  });

  it("puts the Since box away when looking before it, as frame 1360 does", () => {
    const wrapper = controls({ recipe: { ...recipe, decline: "waning" }, year: 1360 });
    expect(wrapper.find("#map-since").exists()).toBe(false);
  });
});

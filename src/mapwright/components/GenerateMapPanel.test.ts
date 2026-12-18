import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import GenerateMapPanel from "@/mapwright/components/GenerateMapPanel.vue";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";

const recipe = startingRecipe({ id: "p", locationType: "town", settlementAncestorType: null, climate: null, terrain: null });
const panel = () => mount(GenerateMapPanel, { props: { recipe, units: "feet" as const } });
// Population, Order, Sprawl, Fortification, Greenery.
const slider = (wrapper: ReturnType<typeof panel>, at: number) => wrapper.findAll('input[type="range"]')[at];

async function drag(input: ReturnType<typeof slider>, value: number) {
  (input.element as HTMLInputElement).value = String(value);
  await input.trigger("input");
}

describe("GenerateMapPanel", () => {
  it("sends nothing while a model slider is dragged, only when it is let go", async () => {
    const wrapper = panel();
    for (const at of [1, 2, 3, 4]) await drag(slider(wrapper, at), 80);
    expect(wrapper.emitted("change")).toBeUndefined();
    await slider(wrapper, 2).trigger("change");
    expect(wrapper.emitted("change")).toEqual([[{ sprawl: 0.8 }, "final"]]);
  });

  it("draws drafts during a population drag and a final picture on release", async () => {
    const wrapper = panel();
    await drag(slider(wrapper, 0), 500);
    await slider(wrapper, 0).trigger("change");
    expect(wrapper.emitted("change")?.map((e) => e[1])).toEqual(["draft", "final"]);
  });

  it("offers to hand Order back to the town only once it is set", async () => {
    const wrapper = panel();
    expect(wrapper.text()).not.toContain("Let the town choose");
    await wrapper.setProps({ recipe: { ...recipe, town: { ...recipe.town, order: 0.9 } } });
    await wrapper.findAll("button").find((b) => b.text() === "Let the town choose")?.trigger("click");
    expect(wrapper.emitted("change")).toEqual([[{ order: null }, "final"]]);
  });

  it("picks the light, the season and the water as mood, and shows the one chosen (bug: a mood row that emits nothing, or the whole mood replaced by one field)", async () => {
    const wrapper = panel();
    const pick = (label: string) => wrapper.findAll("button").find((b) => b.text() === label);
    for (const label of ["Light", "Season", "Water"]) expect(wrapper.text()).toContain(label);
    await pick("Night")?.trigger("click");
    await pick("Winter")?.trigger("click");
    await pick("Lava")?.trigger("click");
    expect(wrapper.emitted("restyle")).toEqual([[{ mood: { light: "night" } }], [{ mood: { season: "winter" } }], [{ mood: { water: "lava" } }]]);
    await wrapper.setProps({ recipe: { ...recipe, mood: { light: "night", season: "winter", water: "lava" } } });
    expect(wrapper.findAll("[aria-checked='true'], [aria-pressed='true']").map((b) => b.text())).toEqual(
      expect.arrayContaining(["Night", "Winter", "Lava"]),
    );
  });
});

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
});

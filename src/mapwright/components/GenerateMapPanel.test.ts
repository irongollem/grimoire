import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import GenerateMapPanel from "@/mapwright/components/GenerateMapPanel.vue";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";

const phone = vi.hoisted(() => ({ on: false }));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/useBreakpoint")>()),
  useIsMobile: () => ref(phone.on),
}));
beforeEach(() => {
  phone.on = false;
});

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

  it("picks the culture of the builders and shows the one chosen (bug: a culture row that emits nothing or the wrong patch)", async () => {
    const wrapper = panel();
    expect(wrapper.text()).toContain("Culture");
    await wrapper.findAll("button").find((b) => b.text() === "Dwarven")?.trigger("click");
    expect(wrapper.emitted("restyle")).toEqual([[{ culture: "dwarven" }]]);
    await wrapper.setProps({ recipe: { ...recipe, culture: "halfling" } });
    expect(wrapper.findAll("[aria-checked='true'], [aria-pressed='true']").map((b) => b.text())).toContain("Halfling");
  });
});

describe("GenerateMapPanel's Look section", () => {
  const body = (wrapper: ReturnType<typeof panel>) => wrapper.find("[class*='border-t']").element as HTMLElement;
  const header = (wrapper: ReturnType<typeof panel>) => wrapper.findAll("button").find((b) => b.text() === "Look")!;

  it("holds hand, paint, culture and the mood, and leaves the units outside (bug: a row left out of the group, or the units hidden with it)", () => {
    const wrapper = panel();
    const inside = body(wrapper).textContent ?? "";
    for (const label of ["Hand", "Paint", "Culture", "Light", "Season", "Water"]) expect(inside).toContain(label);
    expect(inside).not.toContain("Units");
    expect(wrapper.text()).toContain("Units");
  });

  it("is open on a desk or a tablet (bug: the choices hidden from a DM with room to show them)", () => {
    const wrapper = panel();
    expect(header(wrapper).attributes("aria-expanded")).toBe("true");
    expect(body(wrapper).style.display).not.toBe("none");
  });

  it("is shut on a phone and opens when asked (bug: six rows pushing the sliders off a phone, or a header that opens nothing)", async () => {
    phone.on = true;
    const wrapper = panel();
    expect(header(wrapper).attributes("aria-expanded")).toBe("false");
    expect(body(wrapper).style.display).toBe("none");
    await header(wrapper).trigger("click");
    expect(header(wrapper).attributes("aria-expanded")).toBe("true");
    expect(body(wrapper).style.display).not.toBe("none");
    await header(wrapper).trigger("click");
    expect(body(wrapper).style.display).toBe("none");
  });

  it("keeps the units reachable while Look is shut (bug: units inside the drawer)", async () => {
    phone.on = true;
    const wrapper = panel();
    await wrapper.findAll("button").find((b) => b.text() === "Metres")?.trigger("click");
    expect(wrapper.emitted("units")).toEqual([["metres"]]);
  });
});

describe("GenerateMapPanel's starting points", () => {
  const own = { ...recipe, town: { ...recipe.town, land: { wet: 1 }, site: { name: "Ashby", rivers: [], coast: { points: [] } } } };
  async function start(label: string) {
    const wrapper = mount(GenerateMapPanel, { props: { recipe: own, units: "feet" as const, starts: true } });
    await wrapper.findAll("button").find((b) => b.text() === label)?.trigger("click");
    return wrapper.emitted("change");
  }

  it.each([
    ["River crossing", undefined, { name: "Ashby" }],
    ["Harbour town", { sea: { distance: 350 } }, { name: "Ashby" }],
    ["Hill fort", { form: "hills" }, { name: "Ashby", rivers: [] }],
    ["Mountain pass", { form: "mountains" }, { name: "Ashby" }],
  ])("lays the ground of %s and keeps the town's name (bug: the last ground's water or coast left behind)", async (label, land, site) => {
    expect(await start(label)).toEqual([[{ land, site }, "final"]]);
  });

  it("offers none unless the ground is the town's own", () => {
    // Bug: a preset over a town that follows its land, undone the next time it opens.
    expect(panel().text()).not.toContain("Harbour town");
  });
});

describe("GenerateMapPanel on a short screen", () => {
  it("tightens the whole panel and the Look rows when the screen is short, so Light, Season and Water sit within reach (bug: six full-height rows burying the mood a long scroll down on a landscape tablet)", () => {
    const wrapper = panel();
    const short = (el: Element) => el.className.includes("max-height");
    expect(short(wrapper.element)).toBe(true);
    const look = wrapper.find("[class*='border-t'] > div").element;
    expect(short(look)).toBe(true);
    const choiceRow = wrapper.find("[class*='border-t'] > div > div").element;
    expect(short(choiceRow)).toBe(true);
  });

  it("lifts Look above the shape sliders on a short screen and keeps the sliders first in the document (bug: Look left under five sliders, or the DOM order, and so the tab order, reshuffled)", () => {
    const wrapper = panel();
    const section = wrapper.find("section").element;
    expect(section.className).toContain("max-height");
    expect(section.className).toContain("order-1");
    const shape = wrapper.findAll("input[type='range']")[1].element.closest("[class*='order-3']");
    expect(shape).not.toBeNull();
  });
});

describe("GenerateMapPanel's Look rows", () => {
  it("gives the rows the panel's full width: the card has no side border and no side padding (bug: 272px of row squeezed to 225px, so Ink only wrapped and Watercolour touched its edges)", () => {
    const section = panel().find("section");
    expect(section.classes().join(" ")).toContain("border-x-0");
    expect(section.attributes("data-unbounded")).toBeDefined();
    expect(section.classes().join(" ")).toContain("[&>button]:px-0");
    expect(section.classes().join(" ")).toContain("[&>div]:px-0");
  });
});

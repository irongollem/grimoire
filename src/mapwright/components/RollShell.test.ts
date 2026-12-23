import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RollShell from "@/mapwright/components/RollShell.vue";

beforeEach(() => setActivePinia(createPinia()));

vi.mock("vue-router", () => ({ RouterLink: { template: "<a><slot /></a>" } }));

const props = {
  loading: false,
  placeName: "The Reach",
  offered: true,
  refusal: "Only lands can be rolled here.",
  backTo: "/locations",
  ready: true,
  busy: false,
  failure: null,
  changed: null,
  surveying: "Surveying the land",
  summary: "",
  rerollDisabled: false,
  keepDisabled: false,
  keeping: false,
};
const shell = (over: Record<string, unknown> = {}) =>
  mount(RollShell, {
    props: { ...props, ...over },
    slots: { default: "<p>panel</p>", layers: "<i data-testid='layer' />" },
    global: { stubs: { BannerLoader: true } },
  });
const press = (wrapper: ReturnType<typeof shell>, label: string) =>
  wrapper.findAll("button").find((b) => b.text() === label)!.trigger("click");

describe("RollShell", () => {
  it("says why this maker cannot roll the place in the maker's own words (bug: town wording on a land screen)", () => {
    const wrapper = shell({ offered: false });
    expect(wrapper.text()).toContain("No rolled map for this place");
    expect(wrapper.text()).toContain("Only lands can be rolled here.");
    expect(wrapper.find("canvas").exists()).toBe(false);
  });

  it("tells a place that could not be opened from one that cannot be rolled (bug: a deleted place told it has a drawing)", () => {
    const wrapper = shell({ placeName: null, offered: false });
    expect(wrapper.text()).toContain("Could not open this place");
    expect(wrapper.text()).not.toContain("Only lands");
  });

  it("hands the maker the canvas it draws on, with layers and panel in their places (bug: nothing to paint on)", () => {
    const wrapper = shell();
    expect((wrapper.vm as unknown as { canvas: Element }).canvas).toBe(wrapper.find("canvas").element);
    expect(wrapper.find("main [data-testid='layer']").exists()).toBe(true);
    expect(wrapper.find("aside").text()).toContain("panel");
  });

  it("shows the refusal of a changed place over a drawing failure (bug: Try again offered when only reloading helps)", async () => {
    const wrapper = shell({ changed: "Changed elsewhere.", failure: "boom" });
    expect(wrapper.text()).not.toContain("boom");
    await press(wrapper, "Load the place again");
    expect(wrapper.emitted("reload")).toHaveLength(1);
  });

  it("sends each button's own event (bug: Keep wired to Reroll)", async () => {
    const wrapper = shell({ failure: "boom" });
    for (const label of ["Try again", "Reroll", "Keep this map"]) await press(wrapper, label);
    expect(Object.keys(wrapper.emitted()).filter((k) => k !== "click").sort()).toEqual(["keep", "reroll", "retry"]);
  });

  it("waits with the maker's words until the first picture (bug: a land screen surveying a town)", () => {
    expect(shell({ ready: false }).text()).toContain("Surveying the land");
    expect(shell().text()).not.toContain("Surveying the land");
  });
});

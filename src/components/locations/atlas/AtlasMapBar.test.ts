import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import AtlasMapBar from "./AtlasMapBar.vue";

const mountBar = (compact: boolean) => mount(AtlasMapBar, { props: { compact, measure: true, pins: true } });
const zoomThere = (w: ReturnType<typeof mountBar>) =>
  ["Zoom in", "Zoom out", "Fit the map"].every((name) => w.find(`button[aria-label="${name}"]`).exists());

describe("AtlasMapBar", () => {
  it("folds everything but zoom behind … when the free map is narrow (bug: the bar running under a card)", async () => {
    const w = mountBar(true);
    const tools = () => w.get('[data-testid="bar-tools"]').element as HTMLElement;
    expect(tools().style.display).toBe("none");
    expect(zoomThere(w)).toBe(true);
    await w.get('button[aria-label="Map tools"]').trigger("click");
    expect(tools().style.display).toBe("");
  });

  it("shows the tools in the row, with no …, when there is room", () => {
    const w = mountBar(false);
    expect((w.get('[data-testid="bar-tools"]').element as HTMLElement).style.display).toBe("");
    expect(w.find('button[aria-label="Map tools"]').exists()).toBe(false);
  });

  it("turns a tool off by pressing its button again", async () => {
    const w = mount(AtlasMapBar, { props: { measure: true, tool: "measure" } });
    await w.get('button[title="Measure a route"]').trigger("click");
    expect(w.emitted("update:tool")).toEqual([[null]]);
  });

  // Bug: the desk's whole row (tools, zoom) squeezed onto the phone beside the sheet, instead of frame 28's four.
  it("on a phone draws a site's four and none of the desk's tools or zoom", () => {
    const w = mount(AtlasMapBar, { props: { phone: true, editMap: true, explore: true, levelLabel: "Level 1", show: true, measure: true, pins: true } });
    const names = w.findAll("button").map((b) => b.attributes("aria-label") ?? b.text());
    expect(names).toEqual(["Edit map", "Explore", "Level 1", "Show on the map"]);
  });

  // Bug: an empty slip of paper floating over the map where a phone's bar has nothing to hold.
  it("on a phone draws nothing for a map whose tools are all behind the dots", () => {
    const w = mount(AtlasMapBar, { props: { phone: true, measure: true, grid: true, pins: true } });
    expect(w.find('[role="toolbar"]').exists()).toBe(false);
  });
});

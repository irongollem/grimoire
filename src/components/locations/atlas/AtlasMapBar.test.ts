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
});

import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import PlayerMapMoveSheet from "./PlayerMapMoveSheet.vue";
import { moveTo } from "./playerMapMove";

const move = (x: number) => moveTo({ instanceId: "p-1", from: { x: 0, y: 0 }, footprint: 1, to: { x, y: 0 }, speed: 30, usedFeet: 0 });
const byId = (id: string) => `[data-testid="${id}"]`;

describe("PlayerMapMoveSheet", () => {
  it("offers Move and straight there with its own feet, and says which was pressed", async () => {
    const w = mount(PlayerMapMoveSheet, { props: { walk: move(6), straight: move(4) } });
    expect(w.get(byId("map-move-straight")).text()).toBe("Go straight there · 20 of 30 ft");
    await w.get(byId("map-move-straight")).trigger("click");
    await w.get(byId("map-move-confirm")).trigger("click");
    expect(w.emitted("move")).toEqual([["straight"], ["walk"]]);
  });

  it("neither way can be pressed again while the move is being made", () => {
    const w = mount(PlayerMapMoveSheet, { props: { walk: move(6), straight: move(4), busy: true } });
    expect(w.get(byId("map-move-straight")).attributes("disabled")).toBeDefined();
    expect(w.get(byId("map-move-confirm")).attributes("disabled")).toBeDefined();
  });

  it("with no way on foot says so and offers only going straight", () => {
    const w = mount(PlayerMapMoveSheet, { props: { walk: null, straight: move(4) } });
    expect(w.get(byId("map-move-no-way")).text()).toBe("There is no way there on foot.");
    expect(w.find(byId("map-move-confirm")).exists()).toBe(false);
    expect(w.find(byId("map-move-straight")).exists()).toBe(true);
  });
});

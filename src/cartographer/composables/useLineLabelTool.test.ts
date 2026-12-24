import { describe, it, expect, vi } from "vitest";
import { ref } from "vue";
import { useLineLabelTool } from "./useLineLabelTool";
import { emptyLayers, type DungeonMapLayers } from "@/types/dungeonMap.types";

function setup() {
  const layers = ref<DungeonMapLayers>(emptyLayers());
  layers.value.labels.a = { text: "Mill Lane", path: [[1, 1], [6, 1]], size: 0.4, players: true };
  const size = ref(0.4);
  const players = ref(true);
  const pushCommand = vi.fn<(before: string, after: string) => void>();
  const tool = useLineLabelTool({ layers, size, players, snapshotStr: () => JSON.stringify(layers.value), pushCommand, markDirty: vi.fn() });
  const press = (x: number, y: number): void => {
    tool.onPointerDown([x, y]);
    tool.onPointerUp();
  };
  return { layers, size, players, tool, pushCommand, press };
}

const before = (call: [string, string]) => (JSON.parse(call[0]) as DungeonMapLayers).labels.a;

describe("edits from the slip", () => {
  it("the switch writes players as one undo step, and the next label starts from that choice", () => {
    const { layers, players, tool, pushCommand, press } = setup();
    press(3, 1);
    tool.edit({ players: false });
    tool.commit();
    tool.commit();
    expect(layers.value.labels.a.players).toBe(false);
    expect(players.value).toBe(false);
    expect(pushCommand).toHaveBeenCalledTimes(1);
    expect(before(pushCommand.mock.calls[0]).players).toBe(true);
  });

  it("typing is one undo step, filed by the next press when the field never let go", () => {
    const { tool, pushCommand, press } = setup();
    press(3, 1);
    tool.edit({ text: "Tan" });
    tool.edit({ text: "Tan Yard" });
    expect(pushCommand).not.toHaveBeenCalled();
    press(9, 9);
    expect(pushCommand).toHaveBeenCalledTimes(1);
    expect(before(pushCommand.mock.calls[0]).text).toBe("Mill Lane");
  });

  it("files what was typed when the next press is on the same label, or when it is let go", () => {
    const { tool, pushCommand, press } = setup();
    press(3, 1);
    tool.edit({ text: "Tan Yard" });
    press(3, 1);
    expect(pushCommand).toHaveBeenCalledTimes(1);
    tool.edit({ text: "Tan Row" });
    tool.deselect();
    expect(pushCommand).toHaveBeenCalledTimes(2);
  });

  it("with nothing picked the slip changes only what the next label is made with", () => {
    const { layers, size, tool, pushCommand } = setup();
    tool.edit({ size: 0.8 });
    tool.commit();
    expect(size.value).toBe(0.8);
    expect(layers.value.labels.a.size).toBe(0.4);
    expect(pushCommand).not.toHaveBeenCalled();
  });
});

describe("handles", () => {
  it("a drag of a point is one step, however many moves it took", () => {
    const { layers, tool, pushCommand, press } = setup();
    press(3, 1);
    tool.onPointerDown([6, 1]);
    tool.onPointerMove([7, 2]);
    tool.onPointerMove([8, 3]);
    tool.onPointerUp();
    expect(layers.value.labels.a.path).toEqual([[1, 1], [8, 3]]);
    expect(pushCommand).toHaveBeenCalledTimes(1);
    expect(before(pushCommand.mock.calls[0]).path).toEqual([[1, 1], [6, 1]]);
  });

  it("a press on a point that never moves files nothing", () => {
    const { tool, pushCommand, press } = setup();
    press(3, 1);
    press(6, 1);
    expect(tool.run.value).toEqual([]);
    expect(pushCommand).not.toHaveBeenCalled();
  });

  it("a second finger puts the dragged point back", () => {
    const { layers, tool, pushCommand, press } = setup();
    press(3, 1);
    tool.onPointerDown([6, 1]);
    tool.onPointerMove([8, 3]);
    tool.cancelGesture();
    tool.onPointerUp();
    expect(layers.value.labels.a.path).toEqual([[1, 1], [6, 1]]);
    expect(pushCommand).not.toHaveBeenCalled();
  });

  it("a second finger takes up the point the first one put down", () => {
    const { tool } = setup();
    tool.onPointerDown([2, 5]);
    tool.onPointerDown([4, 5]);
    tool.cancelGesture();
    expect(tool.run.value).toEqual([[2, 5]]);
  });
});

describe("picking a name up", () => {
  it("finds a bent name by its letters, which round the corner away from the drawn line", () => {
    const { layers, tool, press } = setup();
    layers.value.labels = { bent: { text: "Crooked Way", path: [[0, 4], [4, 0], [8, 4]], size: 0.4, players: true } };
    // Two corner cuts put the middle of the text well under the apex at (4, 0).
    press(4, 1.2);
    expect(tool.selectedId.value).toBe("bent");
  });

  it("a press on empty ground lets go and starts a new run", () => {
    const { tool, press } = setup();
    press(3, 1);
    press(3, 5);
    expect(tool.selectedId.value).toBeNull();
    expect(tool.run.value).toEqual([[3, 5]]);
  });

  it("lets go of a label that undo took away", () => {
    const { layers, tool, press } = setup();
    press(3, 1);
    layers.value.labels = {};
    tool.dropStaleSelection();
    expect(tool.selectedId.value).toBeNull();
  });
});

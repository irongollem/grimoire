// The options slip: the wall tool's kind picker (and its decal list), the Place slip, and the Select summary of a decorated wall. They were the inspector's
// blocks until the editor moved to a slim bar; EntityCombobox reaches for stores and
// queries this test has no use for, so it is stubbed.
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import CartographerToolOptions from "./CartographerToolOptions.vue";

const FOREST = { labels: { objectPillar: ["Old tree"], wallDecal: ["Outflow pipe", "Rat hole"] } };

function mountOptions(over: Record<string, unknown> = {}) {
  return mount(CartographerToolOptions, {
    props: {
      title: "Wall", activeTool: "wall", placeItem: null, placeLabel: "", placeImageUrl: null,
      placeFootprint: null, placeRotation: 0, selectedPlaced: null, catalogueOpen: true, runtime: null,
      manifest: FOREST,
      activeWallKind: "wall", activeWallDecal: 0, wallDecalCount: 2,
      selectedCell: null,
      selectedCellFloor: false, selectedCellSolid: false, selectedCellEdges: [],
      selectedCellObjectCategory: null, selectedCellLinkedNames: [], annotationText: "",
      linkedNoteId: "", linkedEncounterId: "", linkedTrapId: "", linkedFeatureId: "",
      noteOptions: [], encounterOptions: [], trapOptions: [], featureOptions: [],
      activeTemplateShape: "circle", templateShapes: [], brushRadius: 1.5, rectWalls: true,
      light: { color: "#ffb347", bright: 20, dim: 20 }, lightSelected: false, wallRun: null, wallRefusal: null,
      ...over,
    },
    global: { stubs: { EntityCombobox: true } },
  });
}

function button(wrapper: ReturnType<typeof mountOptions>, label: string) {
  const found = wrapper.findAll("button").find((b) => b.text() === label);
  if (!found) throw new Error(`no button "${label}"`);
  return found;
}

describe("slip chrome", () => {
  it("is a torn slip titled with the tool", () => {
    const wrapper = mountOptions({ title: "Wall · erase" });
    expect(wrapper.element.hasAttribute("data-slip")).toBe(true);
    expect(wrapper.text()).toContain("Wall · erase");
  });

  it("says in a line what a tool with nothing to set does", () => {
    const wrapper = mountOptions({ title: "Tiles", activeTool: "floor" });
    expect(wrapper.text()).toContain("Drag to paint floor");
  });
});

describe("rectangle walls option", () => {
  it("shows the Walls toggle on, and emits the new value when it is flipped", async () => {
    const wrapper = mountOptions({ title: "Rectangle", activeTool: "rect" });
    const box = wrapper.find("input[type=checkbox]");
    expect((box.element as HTMLInputElement).checked).toBe(true);
    expect(wrapper.text()).toContain("Walls");
    expect(wrapper.text()).toContain("Shift makes it square");
    await box.setValue(false);
    expect(wrapper.emitted("update:rectWalls")?.[0]).toEqual([false]);
  });
});

describe("material shape options", () => {
  const oasis = { id: "oasis", name: "Water oasis", walls: { mode: "none" } };

  it("shows the selected shape instead of the cell summary and forwards wall edits and deletion", async () => {
    const wrapper = mountOptions({ activeTool: "select", selectedGroundRegion: oasis });
    expect((wrapper.get('input[aria-label="Shape name"]').element as HTMLInputElement).value).toBe("Water oasis");
    expect(wrapper.text()).not.toContain("Click a cell");
    await button(wrapper, "Hidden").trigger("click");
    expect(wrapper.emitted("update:groundWallMode")?.[0]).toEqual(["hidden"]);
    await button(wrapper, "Delete shape").trigger("click");
    expect(wrapper.emitted("deleteGroundRegion")).toHaveLength(1);
    await wrapper.get('input[aria-label="Shape name"]').setValue("Moonwell");
    expect(wrapper.emitted("update:groundName")?.at(-1)).toEqual(["Moonwell"]);
  });

  it("forwards brush mode and wall settings while naming the selected extension target", async () => {
    const wrapper = mountOptions({ activeTool: "brush", selectedGroundRegion: oasis, brushRegionMode: "extend", brushWallMode: "none" });
    expect(wrapper.text()).toContain("Extending: Water oasis");
    await button(wrapper, "New shape").trigger("click");
    expect(wrapper.emitted("update:brushRegionMode")?.[0]).toEqual(["new"]);
    await button(wrapper, "Visible").trigger("click");
    expect(wrapper.emitted("update:brushWallMode")?.[0]).toEqual(["visible"]);
  });
});

describe("physical wall visibility", () => {
  it.each(["wall", "angledWall", "freehandWall"])("exposes visible and hidden creation for %s", async (activeTool) => {
    const wrapper = mountOptions({ activeTool, wallVisible: true });
    expect(button(wrapper, "Visible").attributes("aria-pressed")).toBe("true");
    await button(wrapper, "Hidden").trigger("click");
    expect(wrapper.emitted("update:wallVisible")?.[0]).toEqual([false]);
  });

  it("changes the selected physical wall visibility without reselecting a tool or deleting it", async () => {
    const wrapper = mountOptions({ activeTool: "select", wallRun: { bones: 3, nodes: 4, doors: 0 }, selectedWallVisible: false });
    expect(button(wrapper, "Hidden").attributes("aria-pressed")).toBe("true");
    await button(wrapper, "Visible").trigger("click");
    expect(wrapper.emitted("update:selectedWallVisible")?.[0]).toEqual([true]);
    expect(wrapper.emitted("update:activeTool")).toBeUndefined();
    expect(wrapper.emitted("deleteWallRun")).toBeUndefined();
  });
});

describe("Shift captions", () => {
  it.each([
    ["wall", "Shift+click runs a straight wall"],
    ["brush", "Shift+click draws a straight line"],
    ["line", "Shift snaps to 45°"],
    ["terrain", "Shift+click draws a straight line"],
  ])("%s says what Shift does", (activeTool, text) => {
    expect(mountOptions({ activeTool }).text()).toContain(text);
  });
});

describe("wall kind block", () => {
  it("offers Wall, Grate, Sluice and Decal, and emits the kind picked", async () => {
    const wrapper = mountOptions();
    for (const label of ["Wall", "Grate", "Sluice", "Decal"]) expect(button(wrapper, label).exists()).toBe(true);
    await button(wrapper, "Sluice").trigger("click");
    expect(wrapper.emitted("update:activeWallKind")?.[0]).toEqual(["sluice"]);
  });

  it("shows no decal list for the painted kinds", () => {
    const wrapper = mountOptions();
    expect(wrapper.text()).not.toContain("Outflow pipe");
  });

  it("names decals from the manifest and emits the variant picked", async () => {
    const wrapper = mountOptions({ activeWallKind: "decal" });
    expect(wrapper.text()).toContain("Outflow pipe");
    await button(wrapper, "Rat hole").trigger("click");
    expect(wrapper.emitted("update:activeWallDecal")?.[0]).toEqual([1]);
  });

  it("falls back to 'Decal n' when the pack names none, and says so when it has none", () => {
    const unnamed = mountOptions({ activeWallKind: "decal", manifest: { labels: undefined } });
    expect(unnamed.text()).toContain("Decal 1");
    expect(unnamed.text()).toContain("Decal 2");
    const none = mountOptions({ activeWallKind: "decal", wallDecalCount: 0 });
    expect(none.text()).toContain("no wall decals");
  });
});

describe("place slip", () => {
  const chest = { kind: "object", category: "objectChest", variant: 1 };

  it("names what is in hand, turns it, and says how to put it down", async () => {
    const wrapper = mountOptions({ title: "Place", activeTool: "place", placeItem: chest, placeLabel: "Iron chest" });
    expect(wrapper.text()).toContain("Iron chest");
    expect(wrapper.text()).toContain("Esc puts it down");
    await button(wrapper, "↻ E").trigger("click");
    expect(wrapper.emitted("update:placeRotation")?.[0]).toEqual([90]);
  });

  it("says so when nothing is in hand", () => {
    const wrapper = mountOptions({ title: "Place", activeTool: "place" });
    expect(wrapper.text()).toContain("Nothing in hand");
  });

  it("shows the selected placed prop with a Delete, instead of the item in hand", async () => {
    const wrapper = mountOptions({
      title: "Place", activeTool: "place", placeItem: chest, placeLabel: "Iron chest",
      selectedPlaced: { name: "Long table", rotation: 90 },
    });
    expect(wrapper.text()).toContain("Long table");
    expect(wrapper.text()).not.toContain("Iron chest");
    await button(wrapper, "Delete").trigger("click");
    expect(wrapper.emitted("deleteSelected")).toHaveLength(1);
  });

  it("offers the catalogue again only while its drawer is closed", async () => {
    const closed = mountOptions({ title: "Place", activeTool: "place", catalogueOpen: false });
    await button(closed, "Catalogue").trigger("click");
    expect(closed.emitted("openCatalogue")).toHaveLength(1);
    const open = mountOptions({ title: "Place", activeTool: "place", catalogueOpen: true });
    expect(open.findAll("button").some((b) => b.text() === "Catalogue")).toBe(false);
  });
});

describe("select summary", () => {
  const selected = {
    activeTool: "select", title: "Select", selectedCell: [0, 0], selectedCellFloor: true,
    selectedCellEdges: [{ side: "N", kind: "wall", decal: 1 }, { side: "W", kind: "wall" }],
  };

  it("is one line until opened", () => {
    const wrapper = mountOptions(selected);
    expect(wrapper.text()).toContain("Cell 0, 0: floor, 2 edges");
    expect(wrapper.text()).not.toContain("Wall (decal)");
  });

  it("marks a decorated wall edge once opened", async () => {
    const wrapper = mountOptions(selected);
    await button(wrapper, "Details").trigger("click");
    expect(wrapper.text()).toContain("Wall (decal)");
    expect(wrapper.text()).toContain("Wall");
  });
});

describe("label field", () => {
  it("waits for a cell, then edits its text", async () => {
    const empty = mountOptions({ activeTool: "annotate", title: "Label" });
    expect(empty.text()).toContain("Click a cell to add a label");
    const wrapper = mountOptions({ activeTool: "annotate", title: "Label", selectedCell: [2, 3], annotationText: "Cellar" });
    const input = wrapper.find("input");
    expect((input.element as HTMLInputElement).value).toBe("Cellar");
    await input.setValue("Crypt");
    expect(wrapper.emitted("update:annotationText")?.[0]).toEqual(["Crypt"]);
  });
});

describe("link, room and brush options", () => {
  it("attaches each kind of entity through its own field, each shown with what is already attached", async () => {
    const wrapper = mountOptions({
      activeTool: "link", title: "Link", selectedCell: [1, 1],
      linkedNoteId: "n1", linkedEncounterId: "e1", linkedTrapId: "t1", linkedFeatureId: "f1",
    });
    const boxes = wrapper.findAllComponents({ name: "EntityCombobox" });
    expect(boxes.map((b) => b.props("modelValue"))).toEqual(["n1", "e1", "t1", "f1"]);
    boxes.forEach((b, i) => b.vm.$emit("update:modelValue", `pick-${i}`));
    expect(wrapper.emitted("update:linkedNoteId")).toEqual([["pick-0"]]);
    expect(wrapper.emitted("update:linkedEncounterId")).toEqual([["pick-1"]]);
    expect(wrapper.emitted("update:linkedTrapId")).toEqual([["pick-2"]]);
    expect(wrapper.emitted("update:linkedFeatureId")).toEqual([["pick-3"]]);
  });

  it("asks for a cell before offering links", () => {
    const wrapper = mountOptions({ activeTool: "link", title: "Link" });
    expect(wrapper.findAllComponents({ name: "EntityCombobox" })).toHaveLength(0);
    expect(wrapper.text()).toContain("Click a cell to attach entities.");
  });

  it("offers each room shape and emits the one picked", async () => {
    const wrapper = mountOptions({
      activeTool: "template", title: "Room",
      templateShapes: [{ id: "circle", label: "Circle", icon: "o" }, { id: "cross", label: "Cross", icon: "+" }],
    });
    await button(wrapper, "+Cross").trigger("click");
    expect(wrapper.emitted("update:activeTemplateShape")).toEqual([["cross"]]);
  });

  it("sizes the brush as a decimal radius and tells the width in feet", async () => {
    const wrapper = mountOptions({ activeTool: "brush", title: "Brush", brushRadius: 1.5 });
    // A radius in cells; a cell is 5 ft, so a radius of 1.5 spans 15 ft.
    expect(wrapper.text()).toContain("15 ft across");
    await wrapper.find("input[type=range]").setValue("2.5");
    expect(wrapper.emitted("update:brushRadius")).toEqual([[2.5]]);
  });
});

describe("the family grid", () => {
  const TOOLS = [
    { id: "brush", label: "Brush", icon: {}, shortcut: "b" },
    { id: "rect", label: "Rectangle", icon: {}, shortcut: "r" },
  ];

  it("lists the family's tools with their keys and reports a pick", async () => {
    const wrapper = mountOptions({ title: "Draw", activeTool: "brush", familyTools: TOOLS });
    const grid = wrapper.find('[aria-label="Draw tools"]');
    expect(grid.text()).toContain("B");
    await grid.findAll("button")[1]!.trigger("click");
    expect(wrapper.emitted("update:activeTool")?.[0]).toEqual(["rect"]);
  });

  it("draws no grid for a family of one tool", () => {
    const wrapper = mountOptions({ title: "Things", activeTool: "place", familyTools: [TOOLS[0]] });
    expect(wrapper.find('[aria-label="Things tools"]').exists()).toBe(false);
  });
});

describe("angled wall options (#1125 story 5)", () => {
  it("offers the kinds an angled wall can be, without Decal, and says how a run ends", async () => {
    const wrapper = mountOptions({ title: "Walls", activeTool: "angledWall" });
    for (const label of ["Wall", "Grate", "Sluice"]) expect(button(wrapper, label).exists()).toBe(true);
    expect(wrapper.findAll("button").some((b) => b.text() === "Decal")).toBe(false);
    expect(wrapper.text()).toContain("Enter or a double-click ends the run");
    await button(wrapper, "Grate").trigger("click");
    expect(wrapper.emitted("update:activeWallKind")?.[0]).toEqual(["grate"]);
  });
});

describe("freehand wall options (#1197)", () => {
  it("says how a stroke is drawn and joined, not how an angled run is ended, and still offers the wall kinds", async () => {
    const wrapper = mountOptions({ title: "Walls", activeTool: "freehandWall" });
    expect(wrapper.text()).toContain("Drag along the wall in the picture");
    expect(wrapper.text()).not.toContain("double-click");
    await button(wrapper, "Sluice").trigger("click");
    expect(wrapper.emitted("update:activeWallKind")?.[0]).toEqual(["sluice"]);
  });
});

describe("light options (#1125 story 5)", () => {
  const lightProps = { title: "Things", activeTool: "light" };
  const field = (wrapper: ReturnType<typeof mountOptions>, label: string) =>
    wrapper.find(`input[aria-label="${label}"]`);

  it("shows the colour and reach of what the next light will be", () => {
    const wrapper = mountOptions(lightProps);
    expect((field(wrapper, "Light colour").element as HTMLInputElement).value).toBe("#ffb347");
    expect((field(wrapper, "Bright light, in feet").element as HTMLInputElement).value).toBe("20");
    expect((field(wrapper, "Dim light, in feet").element as HTMLInputElement).value).toBe("20");
  });

  it("emits a colour change as a patch", async () => {
    const wrapper = mountOptions(lightProps);
    await field(wrapper, "Light colour").setValue("#00ff00");
    expect(wrapper.emitted("update:light")?.[0]).toEqual([{ color: "#00ff00" }]);
  });

  it("holds a reach to the rules' 60 feet", async () => {
    const wrapper = mountOptions(lightProps);
    await field(wrapper, "Bright light, in feet").setValue("200");
    await field(wrapper, "Bright light, in feet").trigger("change");
    expect(wrapper.emitted("update:light")?.[0]).toEqual([{ bright: 60 }]);
  });

  it("refuses to take both radii to zero, which would be a light that lights nothing", async () => {
    const wrapper = mountOptions({ ...lightProps, light: { color: "#ffb347", bright: 0, dim: 20 } });
    await field(wrapper, "Dim light, in feet").setValue("0");
    await field(wrapper, "Dim light, in feet").trigger("change");
    expect(wrapper.emitted("update:light")).toBeUndefined();
  });

  // Every light moves; the choice is how, and each choice writes one kind and clears the other.
  it("switches a light between Flicker and Pulse, writing one and clearing the other", async () => {
    const warm = mountOptions(lightProps);
    await warm.findAll("button").find((b) => b.text() === "Pulse")!.trigger("click");
    expect(warm.emitted("update:light")?.[0]).toEqual([{ pulse: 0.3, flicker: undefined }]);
    const pulsing = mountOptions({ ...lightProps, light: { color: "#ffb347", bright: 20, dim: 20, pulse: 0.3 } });
    await pulsing.findAll("button").find((b) => b.text() === "Flicker")!.trigger("click");
    expect(pulsing.emitted("update:light")?.[0]).toEqual([{ flicker: 0.3, pulse: undefined }]);
  });

  it("offers Delete only while a placed light is picked", async () => {
    expect(mountOptions(lightProps).findAll("button").some((b) => b.text() === "Delete")).toBe(false);
    const picked = mountOptions({ ...lightProps, lightSelected: true });
    await button(picked, "Delete").trigger("click");
    expect(picked.emitted("deleteLight")).toHaveLength(1);
  });
});

describe("Select shows what it picked", () => {
  const select = { title: "Select", activeTool: "select" };

  it("a picked light shows the light's colour, reach and Delete, not a cell summary", async () => {
    const wrapper = mountOptions({ ...select, lightSelected: true, selectedCell: [1, 1] });
    expect(wrapper.text()).toContain("Bright ft");
    expect(wrapper.text()).not.toContain("Cell 1, 1");
    await button(wrapper, "Delete").trigger("click");
    expect(wrapper.emitted("deleteLight")).toHaveLength(1);
  });

  it("a picked prop shows its name and Delete, and no Catalogue button", async () => {
    const wrapper = mountOptions({ ...select, catalogueOpen: false, selectedPlaced: { name: "Campfire", rotation: 0 } });
    expect(wrapper.text()).toContain("Campfire");
    expect(wrapper.findAll("button").some((b) => b.text() === "Catalogue")).toBe(false);
    await button(wrapper, "Delete").trigger("click");
    expect(wrapper.emitted("deleteSelected")).toHaveLength(1);
  });

  it("a picked wall run shows its counts and Delete", async () => {
    const wrapper = mountOptions({ ...select, wallRun: { bones: 4, nodes: 4, doors: 1 } });
    expect(wrapper.text()).toContain("Wall · 4 segments · 1 door");
    await button(wrapper, "Delete").trigger("click");
    expect(wrapper.emitted("deleteWallRun")).toHaveLength(1);
  });

  it("with nothing picked it shows the cell summary", () => {
    expect(mountOptions({ ...select, selectedCell: [1, 1] }).text()).toContain("Cell 1, 1");
  });
});

describe("Find walls in the picture (#1197)", () => {
  it.each(["angledWall", "freehandWall"])("offers it under %s only for a picture with a lined-up grid, and asks for it when pressed", async (activeTool) => {
    const lined = mountOptions({ title: "Walls", activeTool, canFindWalls: true });
    await button(lined, "Find walls in the picture").trigger("click");
    expect(lined.emitted("find-walls")).toHaveLength(1);
    const bare = mountOptions({ title: "Walls", activeTool, canFindWalls: false });
    expect(bare.text()).not.toContain("Find walls in the picture");
  });

  it("is not offered under a tool that draws no walls from a picture", () => {
    expect(mountOptions({ title: "Tiles", activeTool: "floor", canFindWalls: true }).text()).not.toContain("Find walls in the picture");
  });
});

describe("outdoor bounds (#1465)", () => {
  it.each(["wall", "angledWall", "freehandWall"])("%s offers them beside its walls and shows the held one pressed", async (activeTool) => {
    const wrapper = mountOptions({ activeTool, activeWallKind: "hedge" });
    expect(button(wrapper, "Hedge").attributes("aria-pressed")).toBe("true");
    expect(button(wrapper, "Wall").attributes("aria-pressed")).toBe("false");
    await button(wrapper, "Pier edge").trigger("click");
    expect(wrapper.emitted("update:activeWallKind")?.[0]).toEqual(["pier"]);
  });

  it("says which way a cliff falls by how the tool lays it: from the pointer on the grid, from the drawing off it", () => {
    expect(mountOptions({ activeTool: "wall", activeWallKind: "cliff" }).text()).toContain("far side of the line from your pointer");
    expect(mountOptions({ activeTool: "angledWall", activeWallKind: "cliff" }).text()).toContain("to the right of the way you draw");
  });

  it("passes Flip side on from the picked walls", async () => {
    const wrapper = mountOptions({ activeTool: "select", wallRun: { bones: 1, nodes: 2, doors: 0, kind: "cliff", flippable: true } });
    await button(wrapper, "Flip side").trigger("click");
    expect(wrapper.emitted("flipWallRun")).toHaveLength(1);
  });
});

describe("the Label slip (#1465)", () => {
  const label = { text: "Mill Lane", path: [[1, 1], [5, 1]], size: 0.4, players: true };

  it("in a square, keeps the cell's field and writes it", async () => {
    const wrapper = mountOptions({ activeTool: "annotate", selectedCell: [2, 3], annotationText: "Forge" });
    await wrapper.get('input[aria-label="Label for cell 2, 3"]').setValue("Smithy");
    expect(wrapper.emitted("update:annotationText")?.at(-1)).toEqual(["Smithy"]);
    await button(wrapper, "Along a line").trigger("click");
    expect(wrapper.emitted("update:labelMode")?.[0]).toEqual(["line"]);
  });

  it("along a line, the switch edits and files at once, the text files only when the field lets go", async () => {
    const wrapper = mountOptions({ activeTool: "annotate", labelMode: "line", selectedLineLabel: label });
    await wrapper.get("input[type=checkbox]").setValue(false);
    expect(wrapper.emitted("editLineLabel")?.[0]).toEqual([{ players: false }]);
    expect(wrapper.emitted("commitLineLabel")).toHaveLength(1);
    const text = wrapper.get('input[aria-label="Label text"]');
    (text.element as HTMLInputElement).value = "Tan Yard";
    await text.trigger("input");
    expect(wrapper.emitted("editLineLabel")?.at(-1)).toEqual([{ text: "Tan Yard" }]);
    expect(wrapper.emitted("commitLineLabel")).toHaveLength(1);
    await text.trigger("change");
    expect(wrapper.emitted("commitLineLabel")).toHaveLength(2);
    await button(wrapper, "Delete").trigger("click");
    expect(wrapper.emitted("deleteLineLabel")).toHaveLength(1);
  });
});

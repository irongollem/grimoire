import { describe, expect, it, vi } from "vitest";
import { shallowRef } from "vue";
import { usePlacePins } from "@/mapwright/composables/usePlacePins";
import type { MadePlace } from "@/mapwright/lib/place/madePlace";
import type { InventedMark } from "@/mapwright/lib/land/edits";
import type { LandEdit, LandPinKind } from "@/mapwright/public/land";
import type { TownPinKind } from "@/mapwright/public/town";
import type { Pin, Point, View } from "@/mapwright/public/types";
import type { MapPin } from "@/types/location.types";

// Two metres to a CSS pixel, so a pin's mark reaches 14 m from its middle and 20 m once chosen.
const SLOP = { tapSlopMetres: 5, metresPerPixel: 2 };
const VIEW: View = { cx: 0, cy: 0, width: 1600 };

const atlas: MapPin = {
  child_location_id: "mill",
  child_name: "Mill",
  child_type: "other",
  child_image_url: null,
  x: 0.75,
  y: 0.5,
  visible_to_players: true,
};

function setup(rowPins: MapPin[] = [], tapped?: (at: Point, slop: number) => void) {
  let pins: Pin<TownPinKind>[] = [];
  const commit = vi.fn((next: Pin<TownPinKind>[]) => {
    pins = next;
  });
  const tool = usePlacePins({
    recipePins: () => pins,
    rowPins: () => rowPins,
    places: () => [{ id: "inn", name: "The Gull", location_type: "inn", image_url: null }],
    storedView: () => VIEW,
    view: () => VIEW,
    commit,
    newId: () => "n1",
    tapped,
    maxCoord: 20_000,
  });
  tool.on.value = true;
  const drag = (...points: Point[]) => {
    tool.begin(points[0], SLOP);
    points.slice(1).forEach(tool.to);
    tool.end();
  };
  return { tool, commit, drag, now: () => pins };
}

describe("putting places on the map", () => {
  it("drops the chosen place where the map is tapped, and nothing when none is chosen", () => {
    const { tool, drag, now, commit } = setup();
    drag([100, 100]);
    expect(commit).not.toHaveBeenCalled();
    tool.chosen.value = "inn";
    drag([100, 100]);
    expect(now()).toEqual([{ id: "n1", kind: "place", x: 100, y: 100, locationId: "inn" }]);
  });

  it("does not drop a pin where a drag across bare ground began, or while the tool is away", () => {
    // Bug: a swipe or a scroll moving the chosen place.
    const { tool, drag, commit } = setup();
    tool.chosen.value = "inn";
    drag([100, 100], [200, 200]);
    tool.on.value = false;
    drag([100, 100]);
    expect(commit).not.toHaveBeenCalled();
  });

  it("drags a pin the Atlas put there, and follows the finger while it moves", () => {
    // Bug: an Atlas pin that cannot be moved, or a second pin left where the drag began.
    const { tool, now } = setup([atlas]);
    tool.begin([410, 0], SLOP);
    expect(tool.chosen.value).toBe("mill");
    tool.to([500, 50]);
    expect(tool.shown.value).toEqual([{ placeId: "mill", name: "Mill", at: [500, 50] }]);
    tool.end();
    expect(now()).toEqual([{ id: "n1", kind: "place", x: 500, y: 50, locationId: "mill" }]);
  });

  it("a tap on a pin only selects it, though another place was chosen", () => {
    // Bug: tapping a pin to select it piling the chosen place on top of it.
    const { tool, drag, commit } = setup([atlas]);
    tool.chosen.value = "inn";
    drag([400, 0]);
    expect(tool.chosen.value).toBe("mill");
    expect(commit).not.toHaveBeenCalled();
  });

  it("puts a second place down just beside the first, on a finger", () => {
    // Bug: every tap within a wide margin of a pin picking it up, so no two places stand close together.
    const { tool, now } = setup([atlas]);
    tool.chosen.value = "inn";
    tool.begin([430, 0], { tapSlopMetres: 20, metresPerPixel: 2 });
    tool.end();
    expect(now()).toMatchObject([{ locationId: "inn", x: 430 }]);
  });

  it("takes a place off, remembering to take its Atlas pin off too, and Undo brings it back", () => {
    const { tool, drag } = setup([atlas]);
    drag([400, 0]);
    tool.remove();
    expect(tool.shown.value).toEqual([]);
    expect([...tool.removed.value]).toEqual(["mill"]);
    tool.undo();
    expect([...tool.removed.value]).toEqual([]);
    expect(tool.shown.value.map((pin) => pin.placeId)).toEqual(["mill"]);
  });

  it("forgets what was taken off once the place is put back", () => {
    // Bug: a re-placed child still deleted from the Atlas on Keep.
    const { tool, drag } = setup([atlas]);
    drag([400, 0]);
    tool.remove();
    drag([10, 10]);
    expect([...tool.removed.value]).toEqual([]);
  });
});

describe("making a tapped building a place", () => {
  const house: MadePlace = {
    id: "new-house",
    name: "The Eel",
    location_type: "tavern",
    era_start: null,
    parent_id: "town",
    target: {
      kind: "house",
      id: "b1",
      landmark: null,
      name: null,
      at: [100, 100],
      rings: [],
      house: { id: "b1", kind: "house", x: 100, y: 100 },
    },
  };
  const temple: MadePlace = {
    ...house,
    id: "new-temple",
    location_type: "building",
    target: { kind: "landmark", id: "l1", landmark: "temple", name: "St Edda's", at: [-100, 0], rings: [] },
  };

  it("asks what stands at a tap only when no place is chosen", () => {
    // Bug: moving the chosen place also opening the make card, or the card never opening.
    const tapped = vi.fn();
    const { tool, drag } = setup([], tapped);
    drag([100, 100]);
    expect(tapped).toHaveBeenCalledWith([100, 100], 5);
    tool.chosen.value = "inn";
    drag([300, 300]);
    expect(tapped).toHaveBeenCalledTimes(1);
  });

  const housePin = { id: "n1", kind: "house", x: 100, y: 100, locationId: "new-house" };

  it("puts a house's pin in the recipe, so the town holds it", () => {
    const { tool, now } = setup();
    tool.make(house);
    expect(now()).toEqual([housePin]);
    expect(tool.shown.value).toEqual([{ placeId: "new-house", name: "The Eel", at: [100, 100] }]);
  });

  it("puts a landmark's pin in the recipe, so the town holds it", () => {
    const { tool, now } = setup();
    tool.make(temple);
    expect(now()).toEqual([{ id: "n1", kind: "temple", x: -100, y: 0, locationId: "new-temple" }]);
  });

  const cutHere: MadePlace = {
    ...house,
    id: "new-cut",
    target: { kind: "cut", id: "m1", landmark: null, name: null, at: [100, 100], rings: [[[60, 60], [140, 60], [140, 140], [60, 140]]] },
    cut: { squares: 52, mapId: "m1", rooms: [] },
  };

  it("makes a cut over another place's pin (bug: the cut swallowed by the pin its square holds)", () => {
    const { tool } = setup();
    tool.make(temple);
    tool.make({ ...cutHere, target: { ...cutHere.target, at: [-100, 0] } });
    expect(tool.made.value.map((made) => made.id)).toEqual(["new-temple", "new-cut"]);
  });

  it("does not take a cut's pin for the building tapped under it (bug: a building that cannot be made a place)", () => {
    const { tool } = setup();
    tool.make(cutHere);
    tool.make(house);
    expect(tool.made.value.map((made) => made.id)).toEqual(["new-cut", "new-house"]);
  });

  it("does not move a cut's pin, by a drag or by a tap elsewhere (bug: the pin leaving the ground its map was cut from)", () => {
    const { tool, drag, now } = setup();
    tool.make(cutHere);
    const pin = now();
    drag([100, 100], [200, 200]);
    drag([300, 300]);
    expect(now()).toEqual(pin);
  });

  it("does not drag a house's pin off its roof", () => {
    const { tool, drag, now } = setup();
    tool.make(house);
    drag([100, 100], [300, 300]);
    expect(now()).toEqual([housePin]);
  });

  it("lets go of a chosen house pin on a tap elsewhere instead of moving it", () => {
    const { tool, drag, now } = setup();
    tool.make(house);
    tool.chosen.value = "new-house";
    drag([300, 300]);
    expect(now()).toEqual([housePin]);
    expect(tool.chosen.value).toBeNull();
  });

  it("un-makes a place taken off the map, and Undo brings the draft back", () => {
    // Bug: a place taken off still being created on Keep.
    const { tool } = setup();
    tool.make(house);
    tool.chosen.value = "new-house";
    tool.remove();
    expect(tool.made.value).toEqual([]);
    expect(tool.places.value.map((place) => place.id)).toEqual(["inn"]);
    expect(tool.shown.value).toEqual([]);
    tool.undo();
    expect(tool.made.value).toEqual([house]);
  });

  it("un-makes a place on Undo, a landmark's pin with it", () => {
    const { tool, now } = setup();
    tool.make(temple);
    tool.undo();
    expect(tool.made.value).toEqual([]);
    expect(now()).toEqual([]);
  });

  it("forgets the drafts with the place they were made on", () => {
    const { tool } = setup();
    tool.make(house);
    tool.reset();
    expect(tool.made.value).toEqual([]);
  });

  const roof: Point[] = [[-110, -10], [-90, -10], [-90, 10], [-110, 10]];
  const lot: Point[] = [[90, 90], [110, 90], [110, 110], [90, 110]];

  it.each([
    ["a landmark", temple, { ...temple.target, rings: [roof] }],
    ["a house", house, { ...house.target, rings: [lot] }],
  ])("chooses the place %s already is, and makes no second one (bug: two places on one roof)", (_, first, target) => {
    const { tool } = setup();
    tool.make({ ...first, target });
    expect(tool.alreadyPlace(target)).toBe(true);
    expect(tool.chosen.value).toBe(first.id);
    tool.make({ ...first, id: "again", target });
    expect(tool.made.value.map((place) => place.id)).toEqual([first.id]);
  });

  it("knows a held house by its pin even where the Atlas moved the mark (bug: a second place on one house)", () => {
    const { tool } = setup();
    tool.make(house);
    expect(tool.alreadyPlace({ ...house.target, at: [900, 900], house: undefined, pinned: "n1" })).toBe(true);
    expect(tool.chosen.value).toBe("new-house");
  });

  it("knows a kept place by the pin the Atlas holds on the roof, and leaves bare roofs free", () => {
    // Reopened after Keep: a made house has only its `map_pins` row, at (400, 0) metres here.
    const { tool } = setup([atlas]);
    const onIt: Point[] = [[390, -10], [410, -10], [410, 10], [390, 10]];
    expect(tool.alreadyPlace({ ...house.target, at: [406, 6], rings: [onIt] })).toBe(true);
    expect(tool.chosen.value).toBe("mill");
    expect(tool.alreadyPlace({ ...house.target, rings: [lot] })).toBe(false);
  });
});

describe("marking what a place is on a land", () => {
  const land = (rowPins: MapPin[] = []) => {
    let pins: Pin<LandPinKind>[] = [];
    const tool = usePlacePins({
      recipePins: () => pins,
      rowPins: () => rowPins,
      places: () => [{ id: "inn", name: "The Gull", location_type: "city", image_url: null }],
      storedView: () => ({ cx: 0, cy: 0, width: 640_000 }),
      view: () => ({ cx: 0, cy: 0, width: 640_000 }),
      commit: (next) => {
        pins = next;
      },
      newId: () => "n1",
      maxCoord: 400_000,
    });
    tool.on.value = true;
    tool.chosen.value = "inn";
    return { tool, now: () => pins };
  };

  it("puts a place down at a land's distance (bug: clamped to a town's 20 km)", () => {
    const { tool, now } = land();
    tool.begin([150_000, 0], { tapSlopMetres: 500, metresPerPixel: 500 });
    tool.end();
    expect(now()).toMatchObject([{ x: 150_000, kind: "place" }]);
  });

  it("changes the chosen place's kind, keeps it through a move, and Undo takes it back", () => {
    const { tool, now } = land();
    expect(tool.kindOf("inn")).toBeNull();
    tool.setKind("capital");
    expect(now()).toEqual([]);
    tool.begin([150_000, 0], { tapSlopMetres: 500, metresPerPixel: 500 });
    tool.end();
    tool.setKind("capital");
    expect(tool.kindOf("inn")).toBe("capital");
    tool.begin([-150_000, 0], { tapSlopMetres: 500, metresPerPixel: 500 });
    tool.end();
    expect(now()).toMatchObject([{ kind: "capital", x: -150_000 }]);
    tool.undo();
    tool.undo();
    expect(tool.kindOf("inn")).toBe("place");
  });

  it("gives a pin only the Atlas holds a recipe pin where it stands (bug: the choice does nothing)", () => {
    const { tool, now } = land([{ ...atlas, child_location_id: "inn" }]);
    expect(tool.kindOf("inn")).toBe("place");
    tool.setKind("place");
    expect(now()).toEqual([]);
    tool.setKind("city");
    expect(now()).toEqual([{ id: "n1", kind: "city", x: 160_000, y: 0, locationId: "inn" }]);
  });
});

describe("the places a land invented", () => {
  const marks: InventedMark[] = [
    { id: "s-1-1", kind: "settlement", at: [400, 0], name: "Harrow", tier: 1 },
    { id: "r-5-5", kind: "ruin", at: [-300, 100], name: "Old Keep", tier: 0 },
  ];
  function land(rowPins: MapPin[] = []) {
    // Reactive, as the recipe the screen holds them in is.
    const held = shallowRef<LandEdit[]>([]);
    let pins: Pin<LandPinKind>[] = [];
    const tool = usePlacePins({
      recipePins: () => pins,
      rowPins: () => rowPins,
      places: () => [{ id: "inn", name: "The Gull", location_type: "inn", image_url: null }],
      storedView: () => VIEW,
      view: () => VIEW,
      commit: (next) => {
        pins = next;
      },
      newId: () => "n1",
      maxCoord: 20_000,
      marks: () => marks,
      edits: () => held.value,
      commitEdits: (next) => {
        held.value = next;
      },
    });
    tool.on.value = true;
    const drag = (...points: Point[]) => {
      tool.begin(points[0], SLOP);
      points.slice(1).forEach(tool.to);
      tool.end();
    };
    return { tool, drag, edits: () => held.value, pins: () => pins };
  }

  it("takes a child's pin before an invented place under it", () => {
    // Bug: the invented place's ring swallowing a tap meant for the child pin drawn on the same spot.
    const { tool } = land([atlas]);
    tool.begin([400, 0], SLOP);
    expect(tool.chosen.value).toBe("mill");
  });

  it("picks an invented place where no pin is, and drags it into an edit that carries its name, tier and new place", () => {
    // Bug: a drag of an invented place writing a pin (decision 7), or losing its name and tier.
    const { tool, drag, edits, pins } = land();
    drag([400, 0], [500, 50]);
    expect(tool.chosen.value).toBe("s-1-1");
    expect(edits()).toEqual([{ of: "s-1-1", name: "Harrow", tier: 1, at: [500, 50] }]);
    expect(pins()).toEqual([]);
  });

  it("draws a dragged invented place at the finger, and a moved one where it was put", () => {
    // Bug: the ring staying where the drag began until the land is drawn again.
    const { tool, edits } = land();
    tool.begin([400, 0], SLOP);
    tool.to([500, 50]);
    expect(tool.invented.value[0].at).toEqual([500, 50]);
    tool.end();
    expect(edits()).toHaveLength(1);
    expect(tool.invented.value[0].at).toEqual([500, 50]);
  });

  it("writes nothing for a drag that ends where it began", () => {
    // Bug: a wobble out of the slop and back recording a move to the spot it stood on.
    const { drag, edits } = land();
    drag([400, 0], [500, 0], [401, 1]);
    expect(edits()).toEqual([]);
  });

  it("undoes a drag of an invented place on the same stack as the child pins", () => {
    // Bug: an invented place's move that Undo cannot reach, or one that undoes a pin instead.
    const { tool, drag, edits } = land([atlas]);
    drag([-300, 100], [-250, 120]);
    expect(edits()).toHaveLength(1);
    expect(tool.canUndo.value).toBe(true);
    tool.undo();
    expect(edits()).toEqual([]);
    expect(tool.canUndo.value).toBe(false);
  });

  it("takes an invented place off with a gone edit that carries nothing else, and Undo brings it back", () => {
    // Bug: Remove on an invented place rewriting a pin, or leaving it standing.
    const { tool, drag, edits } = land();
    drag([-300, 100]);
    tool.remove();
    expect(edits()).toEqual([{ of: "r-5-5", gone: true }]);
    expect(tool.invented.value.map((m) => m.id)).toEqual(["s-1-1"]);
    expect(tool.chosen.value).toBeNull();
    tool.undo();
    expect(edits()).toEqual([]);
  });

  it("renames keeping where it was moved to, and writes nothing for an empty or unchanged name", () => {
    // Bug: a rename dropping the move, or an emptied box wiping the name.
    const { tool, drag, edits } = land();
    drag([400, 0], [500, 50]);
    tool.rename("Harrowgate");
    expect(edits()).toEqual([{ of: "s-1-1", name: "Harrowgate", tier: 1, at: [500, 50] }]);
    tool.rename("   ");
    tool.rename("Harrowgate");
    expect(edits()).toHaveLength(1);
    tool.rename("x".repeat(200));
    expect(edits()[0].name).toHaveLength(80);
  });

  it("does not drop a child place on the map when an invented one is chosen and the bare map is tapped", () => {
    // Bug: the invented id handled as a child, so a tap beside it put a pin that names no place.
    const { tool, drag, pins } = land();
    drag([400, 0]);
    drag([0, 800]);
    expect(pins()).toEqual([]);
    expect(tool.chosen.value).toBeNull();
  });

  it("offers no invented places to a town", () => {
    // Bug: a town's tool gaining marks or edits from nothing.
    const { tool } = setup();
    expect(tool.invented.value).toEqual([]);
    tool.rename("x");
    expect(tool.canUndo.value).toBe(false);
  });
});

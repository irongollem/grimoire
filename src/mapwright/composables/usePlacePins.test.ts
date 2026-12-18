import { describe, expect, it, vi } from "vitest";
import { usePlacePins } from "@/mapwright/composables/usePlacePins";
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

function setup(rowPins: MapPin[] = []) {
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

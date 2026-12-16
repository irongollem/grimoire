import { describe, expect, it } from "vitest";
import { inheritedPin } from "./inherited";

const place = (id: string, parent_id: string | null, name_culture_id: string | null = null) => ({ id, name: id.toUpperCase(), parent_id, name_culture_id });
const map = (...places: ReturnType<typeof place>[]) => new Map(places.map((p) => [p.id, p]));

describe("inheritedPin", () => {
  // Bug caught: the nearest ancestor's pin skipped for a farther one, or the ancestor's name not reported.
  it("is the nearest ancestor's pin, with that ancestor's name", () => {
    const places = map(place("coast", null, "far"), place("saltmere", "coast", "near"), place("quay", "saltmere"));
    expect(inheritedPin("saltmere", places)).toEqual({ cultureId: "near", from: "SALTMERE" });
  });

  // Bug caught: an unpinned parent hiding the pin of the grandparent.
  it("walks past parents with no pin", () => {
    const places = map(place("coast", null, "far"), place("saltmere", "coast"));
    expect(inheritedPin("saltmere", places)).toEqual({ cultureId: "far", from: "COAST" });
  });

  // Bug caught: a parent cycle in the data looping the walk forever.
  it("stops on a cycle and says nothing is inherited", () => {
    expect(inheritedPin("a", map(place("a", "b"), place("b", "a")))).toBeNull();
  });

  // Bug caught: a top-level place (no parent) claiming an inheritance.
  it("is null with no parent", () => {
    expect(inheritedPin(null, map(place("a", null, "x")))).toBeNull();
  });
});

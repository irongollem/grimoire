import { describe, expect, it } from "vitest";
import { subtreeOf, type NamePlace } from "./useNameContext";

const place = (id: string, parent_id: string | null): NamePlace => ({ id, name: id, parent_id, location_type: null, terrain: null, climate: null, name_culture_id: null });

describe("subtreeOf", () => {
  // Bug caught: the place's children left out (learned names from "Saltmere" missing its streets), or a sibling's included.
  it("is the place and everything under it, nothing beside it", () => {
    const places = [place("coast", null), place("saltmere", "coast"), place("quay", "saltmere"), place("lane", "quay"), place("holt", "coast")];
    expect(subtreeOf("saltmere", places).map((p) => p.id).sort()).toEqual(["lane", "quay", "saltmere"]);
  });

  // Bug caught: a parent cycle in the data looping the walk forever.
  it("stops on a cycle", () => {
    expect(subtreeOf("a", [place("a", "b"), place("b", "a")]).map((p) => p.id).sort()).toEqual(["a", "b"]);
  });
});

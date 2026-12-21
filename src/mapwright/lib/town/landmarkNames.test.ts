import { describe, expect, it } from "vitest";
import { namedLandmarks } from "@/mapwright/lib/town/landmarkNames";
import type { Label, Landmark } from "@/mapwright/public/town";

const landmark = (id: string, born: number, pin: string | null = null): Landmark => ({
  id,
  kind: "hall",
  at: [10, -4],
  angle: 0,
  radius: 5,
  pin,
  stages: [{ born, form: "hall", parts: [] }],
});
const label = (ref: string, texts: { born: number; text: string }[], kind: Label["kind"] = "landmark"): Label => ({
  id: `l:${ref}`,
  kind,
  texts,
  at: [10, -4],
  along: null,
  priority: 60,
  ref,
  span: null,
});

describe("namedLandmarks", () => {
  it("names a landmark by the label that points at it, where it stands", () => {
    const model = { landmarks: [landmark("h", 0)], labels: [label("h", [{ born: 0, text: "Market Hall" }])] };
    expect(namedLandmarks(model, 1)).toEqual([{ name: "Market Hall", at: [10, -4] }]);
  });

  // Bug: a street or district label, or a house, taking the name of a building.
  it("ignores labels of streets and districts, even when they point at the id", () => {
    const model = { landmarks: [landmark("h", 0)], labels: [label("h", [{ born: 0, text: "Mill Lane" }], "street")] };
    expect(namedLandmarks(model, 1)).toEqual([]);
  });

  // Bug: a landmark not yet built, or the name it will have later, being matched at an earlier moment.
  it("reads the lettering as it stands at the moment, and leaves out what is not yet built", () => {
    const model = {
      landmarks: [landmark("m", 0), landmark("k", 0.4)],
      labels: [label("m", [{ born: 0, text: "The Motte" }, { born: 0.5, text: "The Keep" }]), label("k", [{ born: 0, text: "Guildhall" }])],
    };
    expect(namedLandmarks(model, 0.2).map((l) => l.name)).toEqual(["The Motte"]);
    expect(namedLandmarks(model, 0.6).map((l) => l.name)).toEqual(["The Keep", "Guildhall"]);
  });

  // Bug: a landmark a pin already holds being offered to a second place.
  it("leaves out a landmark a pin holds", () => {
    const model = { landmarks: [landmark("h", 0, "pin-1")], labels: [label("h", [{ born: 0, text: "Market Hall" }])] };
    expect(namedLandmarks(model, 1)).toEqual([]);
  });
});

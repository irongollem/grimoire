import { describe, expect, it } from "vitest";
import { LANDMARK_RADIUS, landmarkStage } from "@/mapwright/lib/town/landmarkPlans";
import { direction } from "@/mapwright/lib/trig";
import type { LandmarkKind } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const FORMS: [LandmarkKind, string][] = [
  ["temple", "shrine"],
  ["temple", "temple"],
  ["keep", "motte"],
  ["keep", "keep"],
  ["hall", "hall"],
  ["guildhall", "guildhall"],
  ["mill", "mill"],
  ["docks", "docks"],
  ["well", "well"],
];

const AT: Point = [200, -130];
const ANGLE = 2.2;

/** A world point back in the landmark's frame. */
function local([x, y]: Point): Point {
  const [c, s] = direction(ANGLE);
  return [(x - AT[0]) * c + (y - AT[1]) * s, -(x - AT[0]) * s + (y - AT[1]) * c];
}

describe("landmark footprints", () => {
  it.each(FORMS)("%s as %s stays on its own ground", (kind, form) => {
    // Bug: a mistyped coordinate or an unturned part, which builds over the neighbours.
    const stage = landmarkStage(kind, form, AT, ANGLE, 0.3);
    expect(stage.parts.length).toBeGreaterThan(0);
    const points = [...(stage.enclosure?.ring ?? []), ...(stage.enclosure?.towers ?? [])];
    for (const part of stage.parts) {
      expect(part.ring.length).toBeGreaterThanOrEqual(3);
      points.push(...part.ring, ...part.ridge);
    }
    for (const point of points) {
      const [x, y] = local(point);
      // Only the docks reach out over the water.
      const reach = kind === "docks" && y > 0 ? 1.5 : 1;
      expect(Math.sqrt(x * x + y * y)).toBeLessThanOrEqual(LANDMARK_RADIUS[kind] * reach);
    }
    if (stage.mound !== undefined) expect(stage.mound).toBeLessThanOrEqual(LANDMARK_RADIUS[kind]);
  });

  it("turns a part with the landmark and puts the ridge along its longer side", () => {
    // Bug: the angle ignored or mirrored, or a ridge across the short side of a roof.
    const [hall] = landmarkStage("hall", "hall", [10, 20], Math.PI / 2, 0).parts;
    const [a, b] = hall.ridge;
    // A quarter turn takes local +x to south (+y): the 26 m ridge of the 13 by 6 half-sides runs north-south.
    expect([a[0], a[1], b[0], b[1]].map((v) => Math.round(v * 1000) / 1000)).toEqual([10, 7, 10, 33]);
  });

  it("points the jetties toward local +y", () => {
    // Bug: docks mirrored, so the jetties run inland.
    const jetties = landmarkStage("docks", "docks", AT, ANGLE, 0).parts.filter((p) => p.role === "jetty");
    expect(jetties.length).toBeGreaterThanOrEqual(2);
    for (const jetty of jetties) expect(Math.max(...jetty.ring.map((p) => local(p)[1]))).toBeGreaterThan(20);
  });

  it("dates the stage and every part with the raw time", () => {
    // Bug: a part left at 0, so it stands before its landmark does.
    const stage = landmarkStage("temple", "temple", AT, ANGLE, 0.45);
    expect([stage.born, ...stage.parts.map((p) => p.born)]).toEqual([0.45, 0.45, 0.45, 0.45, 0.45]);
  });

  it("builds a mound and palisade first, then a towered curtain", () => {
    // Bug: the two forms of the keep swapped or losing their enclosure.
    const motte = landmarkStage("keep", "motte", AT, ANGLE, 0.3);
    const keep = landmarkStage("keep", "keep", AT, ANGLE, 0.5);
    expect([motte.enclosure?.kind, motte.enclosure?.towers.length, motte.mound !== undefined]).toEqual(["palisade", 0, true]);
    expect([keep.enclosure?.kind, keep.mound]).toEqual(["curtain", undefined]);
    expect(keep.enclosure?.towers.length).toBeGreaterThan(0);
  });

  it.each(["keep", "toString"])("refuses %s as a form of temple", (form) => {
    // Bug: an unknown form drawing nothing, or finding a prototype member.
    expect(() => landmarkStage("temple", form, AT, ANGLE, 0)).toThrow(`No ${form} form of temple`);
  });
});

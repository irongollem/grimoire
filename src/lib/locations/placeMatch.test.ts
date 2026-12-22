import { describe, expect, it } from "vitest";
import { matchByName } from "@/lib/locations/placeMatch";

const hall = { name: "Market Hall", x: 0.4, y: 0.5 };
const mill = { name: "Raven Mill", x: 0.7, y: 0.2 };

describe("matchByName", () => {
  it("puts a place on the landmark of its name", () => {
    const got = matchByName([{ id: "a", name: "Market Hall" }, { id: "b", name: "Raven Mill" }], [hall, mill]);
    expect(got.get("a")).toEqual({ x: 0.4, y: 0.5 });
    expect(got.get("b")).toEqual({ x: 0.7, y: 0.2 });
  });

  // Bug: a place with no landmark of its name taking the nearest or a similar one.
  it("leaves a place with no landmark of its name out", () => {
    expect(matchByName([{ id: "a", name: "Market Square" }, { id: "b", name: "Mill" }], [hall, mill]).size).toBe(0);
  });

  // Bug: a case or a stray space making the same words miss.
  it("takes no notice of case or the spaces around a name", () => {
    expect(matchByName([{ id: "a", name: "  market HALL " }], [hall]).get("a")).toEqual({ x: 0.4, y: 0.5 });
  });

  // Bug: two buildings of one name giving the place whichever came first.
  it("leaves a name that two landmarks carry spread", () => {
    expect(matchByName([{ id: "a", name: "Market Hall" }], [hall, { ...hall, x: 0.1 }]).size).toBe(0);
  });

  // Bug: two places of one name both piling onto the one building.
  it("leaves two places of one name spread", () => {
    expect(matchByName([{ id: "a", name: "Market Hall" }, { id: "b", name: "market hall" }], [hall]).size).toBe(0);
  });

  // Bug: a blank place name matching a blank landmark.
  it("never matches a blank name", () => {
    expect(matchByName([{ id: "a", name: " " }], [{ name: "", x: 0, y: 0 }]).size).toBe(0);
  });
});

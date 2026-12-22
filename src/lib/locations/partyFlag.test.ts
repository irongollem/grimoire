import { describe, expect, it } from "vitest";
import { FLAG_HEADROOM, flagBelow } from "@/lib/locations/partyFlag";

const keep = { x: 0, y: 100, width: 390, height: 400 };

describe("flagBelow", () => {
  // Bug (r1 final-phone-saltmere): a pin 50px under the top row left the flag and its label cut off beneath it.
  it("hangs below when there is less headroom than the flag needs", () => {
    expect(flagBelow({ x: 200, y: 100 + FLAG_HEADROOM - 1 }, keep)).toBe(true);
  });
  it("stands above when the headroom is exactly enough", () => {
    expect(flagBelow({ x: 200, y: 100 + FLAG_HEADROOM }, keep)).toBe(false);
  });
  // Bug: flipping a pin that is off screen above the free rect (nothing to read there anyway).
  it("does not flip a pin outside the visible map", () => {
    expect(flagBelow({ x: 200, y: 20 }, keep)).toBe(false);
    expect(flagBelow({ x: 500, y: 110 }, keep)).toBe(false);
  });
  it("stands above when the frame is not measured", () => {
    expect(flagBelow(null, keep)).toBe(false);
    expect(flagBelow({ x: 1, y: 1 }, null)).toBe(false);
  });
});

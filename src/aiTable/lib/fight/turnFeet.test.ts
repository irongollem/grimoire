import { describe, expect, it } from "vitest";
import { turnFeet } from "./turnFeet";

describe("turnFeet", () => {
  // Bug: the Dash doubled the sheet's stored speed, so a slowed or hasted character dashed a distance its walk did not make.
  it("a Dash doubles the composed walking speed it is given", () => {
    expect(turnFeet({ walkFeet: 15, dashed: true, actionUsed: true })).toEqual({ speedFeet: 30, dashFeet: 0 });
    expect(turnFeet({ walkFeet: 15, dashed: false, actionUsed: true })).toEqual({ speedFeet: 15, dashFeet: 0 });
  });

  // Bug: a Dash offered with the Action already spent, or offered again after one was taken.
  it("offers the Dash only while the Action is unspent and no Dash was taken", () => {
    expect(turnFeet({ walkFeet: 40, dashed: false, actionUsed: false })).toEqual({ speedFeet: 40, dashFeet: 40 });
    expect(turnFeet({ walkFeet: 40, dashed: true, actionUsed: false }).dashFeet).toBe(0);
  });
});

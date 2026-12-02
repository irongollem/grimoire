import { describe, expect, it } from "vitest";
import { checkFootageShot, footageWindow } from "./footage";

describe("footageWindow", () => {
  it("plays the whole clip at normal speed by default", () => {
    expect(footageWindow({ file: "a.mov" }, 5)).toEqual({ from: 0, to: 5, speed: 1, duration: 5 });
  });
  it("a cut played at double speed is half as long", () => {
    expect(footageWindow({ file: "a.mov", from: 1, to: 5, speed: 2 }, 6).duration).toBe(2);
  });
  it("a cut that runs past the end of the clip is an error, not a frozen tail", () => {
    expect(() => footageWindow({ file: "a.mov", to: 9 }, 5)).toThrow(/past the end/);
  });
  it("an empty cut and a zero speed are errors", () => {
    expect(() => footageWindow({ file: "a.mov", from: 3, to: 3 }, 5)).toThrow(/not a cut/);
    expect(() => footageWindow({ file: "a.mov", speed: 0 }, 5)).toThrow(/speed/);
  });
});

describe("checkFootageShot", () => {
  it("a footage shot that also drives a page is an error", () => {
    expect(() => checkFootageShot({ id: "a", footage: {}, run: () => undefined })).toThrow(/cannot also have run/);
  });
  it("a shot with neither a run nor footage is an error", () => {
    expect(() => checkFootageShot({ id: "a" })).toThrow(/neither/);
  });
});

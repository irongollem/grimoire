import { describe, expect, it } from "vitest";
import type { RecordedShot } from "../types";
import { splitCrop } from "./splitVideo";

const shot = (over: Partial<RecordedShot>): RecordedShot => ({ id: "s", caption: "", narration: "", file: "s.mp4", duration: 4, cues: [], device: "desktop", ...over });

describe("a split's laptop crop", () => {
  it("cuts out what the camera was pointed at from the first frame, so the map fills the half", () => {
    const crop = splitCrop(shot({ camera: [{ t: 0.04, rect: { x: 513, y: 301, width: 1958, height: 979 } }] }));
    expect(crop).toEqual({ x: 514, y: 302, width: 1958, height: 980 });
  });

  it("ignores a camera that only moves later, as a split always did", () => {
    expect(splitCrop(shot({ camera: [{ t: 1.2, rect: { x: 0, y: 0, width: 900, height: 600 } }] }))).toBeNull();
  });

  it("leaves a phone whole: its half already keeps the top of the screen", () => {
    expect(splitCrop(shot({ device: "phone", camera: [{ t: 0, rect: { x: 0, y: 0, width: 900, height: 600 } }] }))).toBeNull();
  });

  it("leaves a clip with no camera whole", () => {
    expect(splitCrop(shot({}))).toBeNull();
  });
});

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkFootageShot, filmFootage, footageWindow } from "./footage";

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

describe("filmFootage", () => {
  let dir = "";
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "promo-footage-"));
    mkdirSync(join(dir, "real"));
    // A portrait phone clip with a sound track and the place it was filmed in.
    execFileSync("ffmpeg", [
      "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=360x640:rate=30:duration=2", "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
      "-c:v", "libx264", "-c:a", "aac", "-shortest", "-metadata", "location=+52.3700+004.8900/", "-metadata:s:v:0", "comment=filmed at home", "-metadata", "title=Maya's party",
      join(dir, "real", "phone.mp4"),
    ]);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const probe = (file: string, args: string[]) => execFileSync("ffprobe", ["-v", "error", ...args, "-of", "default=nw=1", file], { encoding: "utf8" });

  it("the camera's own audio is dropped: a child may be in it", () => {
    const out = join(dir, "out.mp4");
    expect(probe(join(dir, "real", "phone.mp4"), ["-select_streams", "a", "-show_entries", "stream=codec_type"])).toContain("audio");
    filmFootage(dir, { file: "phone.mp4" }, { width: 108, height: 192 }, out);
    expect(probe(out, ["-select_streams", "a", "-show_entries", "stream=codec_type"])).toBe("");
  });
  it("location and every other tag of the original are stripped", () => {
    const out = join(dir, "out2.mp4");
    filmFootage(dir, { file: "phone.mp4" }, { width: 108, height: 192 }, out);
    const tags = probe(out, ["-show_entries", "format_tags:stream_tags"]);
    expect(tags).not.toMatch(/location|52\.37|Maya|filmed at home/);
  });
  it("is cover-fitted to the canvas and plays as long as the cut over its speed", () => {
    const out = join(dir, "out3.mp4");
    const r = filmFootage(dir, { file: "phone.mp4", from: 0, to: 2, speed: 2 }, { width: 192, height: 108 }, out);
    expect(probe(out, ["-select_streams", "v", "-show_entries", "stream=width,height"])).toMatch(/width=192\s+height=108/);
    expect(r.duration).toBeCloseTo(1, 0);
  });
  it("a missing file is an error that names the path", () => {
    expect(() => filmFootage(dir, { file: "nope.mov" }, { width: 108, height: 192 }, join(dir, "x.mp4"))).toThrow(`Footage not found: ${join(dir, "real", "nope.mov")}`);
  });
});

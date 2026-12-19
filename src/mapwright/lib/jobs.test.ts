import { describe, expect, it } from "vitest";
import { answer, type KernelJob, type PathJob, type WindowJob } from "@/mapwright/lib/jobs";
import { compileTerrain, type TerrainSpec } from "@/mapwright/lib/terrain";

const terrain: TerrainSpec = {
  seed: 3,
  profile: { top: 8, bottom: 2, relief: 20, gain: 0.5, bias: 30, waterDepth: 6, rise: 10, greenery: 0.5 },
  strokes: [{ id: "r", kind: "river", paths: [[[0, -200], [0, 200]]], radius: 12 }],
  pins: [],
};

const windowJob: WindowJob = {
  kind: "window",
  terrain,
  rect: { x0: -32, y0: -32, x1: 32, y1: 32 },
  lod: 3,
  channels: ["height", "cover"],
};

/** East to west across the river, which only a ford crosses. */
const pathJob: PathJob = {
  kind: "path",
  terrain,
  cost: { slope: 0, water: null, cover: 0 },
  from: [-64, 0],
  to: [64, 0],
  lod: 3,
  within: { x0: -96, y0: -96, x1: 96, y1: 96 },
};

describe("kernel jobs", () => {
  it("answers a window with the terrain's own, its courses, and the buffers to hand over", () => {
    // Bug: a dispatcher that drops a field, or copies megabytes back.
    const { reply, transfer } = answer({ id: 5, job: windowJob });
    const direct = compileTerrain(terrain).window(windowJob);
    expect(reply).toEqual({ id: 5, ok: true, result: { ...direct, courses: compileTerrain(terrain).courses } });
    const result = reply.ok && "channels" in reply.result ? reply.result : null;
    expect(transfer).toEqual([result?.channels.height?.buffer, result?.channels.cover?.buffer]);
  });

  it("routes a path over the job's terrain, cost and limits", () => {
    // Bug: the cost spec or `within` not passed on, so a road walks through the river.
    const blocked = answer({ id: 1, job: pathJob }).reply;
    expect(blocked.ok && "found" in blocked.result && blocked.result.found).toBe(false);
    const forded = answer({ id: 2, job: { ...pathJob, cost: { slope: 0, water: 4, cover: 0 } } }).reply;
    expect(forded.ok && "found" in forded.result && forded.result.found).toBe(true);
  });

  it("answers a job that throws, so nothing waits forever", () => {
    // Bug: an exception escaping the worker's handler, leaving the caller's promise unsettled.
    const huge: KernelJob = { ...windowJob, rect: { x0: 0, y0: 0, x1: 1e6, y1: 1e6 } };
    const { reply } = answer({ id: 9, job: huge });
    expect(reply).toMatchObject({ id: 9, ok: false, message: expect.stringContaining("too large") });
  });
});

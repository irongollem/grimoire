/*
 * What the kernel does off the main thread. Only data crosses the boundary, and every job carries its whole
 * TerrainSpec, so a reply is a function of its request and nothing the worker remembers.
 */
import { terrainCost, type CostSpec } from "@/mapwright/lib/cost";
import { findPath, type PathResult } from "@/mapwright/lib/path";
import type { Course } from "@/mapwright/lib/strokes";
import { compileTerrain, type Channel, type TerrainSpec, type TerrainWindow } from "@/mapwright/lib/terrain";
import type { Point, Rect } from "@/mapwright/public/types";

export interface WindowJob {
  kind: "window";
  terrain: TerrainSpec;
  rect: Rect;
  lod: number;
  channels?: readonly Channel[];
}

export interface PathJob {
  kind: "path";
  terrain: TerrainSpec;
  cost: CostSpec;
  from: Point;
  to: Point;
  lod: number;
  within?: Rect;
  maxNodes?: number;
}

export type KernelJob = WindowJob | PathJob;

export type WindowResult = TerrainWindow & { courses: readonly Course[] };

export type KernelResult<J extends KernelJob = KernelJob> = J extends WindowJob ? WindowResult : PathResult;

export interface KernelRequest {
  id: number;
  job: KernelJob;
}

export type KernelReply = { id: number; ok: true; result: KernelResult } | { id: number; ok: false; message: string };

/** The whole job, pure: the worker, the main-thread fallback and the tests all come through here. */
export function runJob(job: KernelJob): KernelResult {
  const terrain = compileTerrain(job.terrain);
  if (job.kind === "window") return { ...terrain.window(job), courses: terrain.courses };
  const { from, to, lod, within, maxNodes } = job;
  return findPath({ from, to, lod, within, maxNodes, cost: terrainCost(terrain, job.cost, lod) });
}

/** A request's reply, with the buffers to hand over rather than copy. A job that throws still answers. */
export function answer({ id, job }: KernelRequest): { reply: KernelReply; transfer: ArrayBuffer[] } {
  try {
    const result = runJob(job);
    const transfer = "channels" in result ? Object.values(result.channels).map((values) => values.buffer) : [];
    return { reply: { id, ok: true, result }, transfer };
  } catch (error) {
    return { reply: { id, ok: false, message: error instanceof Error ? error.message : String(error) }, transfer: [] };
  }
}

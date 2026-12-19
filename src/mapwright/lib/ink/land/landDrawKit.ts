/*
 * A test helper: a `LandDraw` of a land at a view, with a spy for a pen, and a sink that keeps what is laid on it. Not
 * imported by anything that ships.
 */
import { landDrawOf } from "@/mapwright/lib/ink/land/landScene";
import { landInput, landOptions } from "@/mapwright/lib/ink/land/landSceneKit";
import type { LandDraw, LandSceneInput } from "@/mapwright/lib/ink/land/landTypes";
import { createOpList, spyPen, type SpyPen } from "@/mapwright/lib/ink/opList";
import type { Op } from "@/mapwright/lib/ink/types";
import type { LandInkOptions } from "@/mapwright/public/ink";

export const viewAt = (cx: number, cy: number, width: number) => ({ cx, cy, width });

/** A draw of `over`'s land, with its pen replaced by one that records every call. */
export function spied(over: Partial<LandSceneInput> = {}): { draw: LandDraw; pen: SpyPen } {
  const pen = spyPen();
  return { draw: { ...landDrawOf(landInput(over)), pen }, pen };
}

export const optionsOf = (over: Partial<LandInkOptions>) => landOptions(over);

/** The ops one part lays on a sink, by layer. */
export function laid(run: (sink: ReturnType<typeof createOpList>) => void): ReturnType<typeof createOpList>["layers"] {
  const list = createOpList();
  run(list);
  return list.layers;
}

/** The ids of every stroke the pen was asked for. */
export const idsOf = (pen: SpyPen): string[] => pen.calls.map((call) => call.stroke.id);

export const countOf = (pen: SpyPen, id: string): number => pen.calls.filter((call) => call.stroke.id === id).length;

export const discsOf = (ops: readonly Op[]) => ops.filter((op) => op.t === "discs");

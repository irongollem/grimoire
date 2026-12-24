/*
 * What a lettering plate answers beside its picture: which names it holds, and where and how strongly the painting
 * under it is to be lit (#1477). Shared by the town's and the land's render jobs.
 */
import { NAME_LIGHT, withoutSmall } from "@/mapwright/lib/ink/paintedNames";
import { renderNameLight, type CanvasLike, type MakeCanvas } from "@/mapwright/lib/ink/render";
import type { InkScene, Rgb } from "@/mapwright/lib/ink/types";

export interface NameLight {
  /** The letters of the names without a patch, the plate's size. */
  letters: Blob;
  paper: Rgb;
  /** In the plate's pixels. */
  reach: number;
  passes: number;
  lift: number;
}

/** The scene a lettering plate is drawn from, and the names left off it. */
export function platedScene(scene: InkScene, smallNames: boolean): { scene: InkScene; left: string[] } {
  const { kept, left } = withoutSmall(scene.placed, smallNames);
  return { scene: { ...scene, placed: kept, printed: kept.map((label) => label.text) }, left };
}

export async function nameLight(
  scene: InkScene,
  maker: keyof typeof NAME_LIGHT,
  ratio: number,
  env: { makeCanvas: MakeCanvas; toPng(canvas: CanvasLike): Promise<Blob> },
): Promise<NameLight> {
  const { reach, passes, lift } = NAME_LIGHT[maker];
  const letters = await env.toPng(renderNameLight(scene, env.makeCanvas, ratio));
  return { letters, paper: scene.paper, reach: reach * ratio, passes, lift };
}

/** The silent video of a split-screen shot: two clips stacked on the page, played together, over one caption. */
import { join } from "node:path";
import { layoutFor, type Layout } from "../layouts";
import type { PlannedShot } from "../timeline";
import { snapToFrame } from "../timeline";
import { START_SNAP } from "../camera";
import type { RecordedShot } from "../types";
import type { Card } from "./cards";
import { ffmpeg, INTERMEDIATE } from "./ffmpeg";
import { popCenterY, SPLIT_POP_X, textAndPops } from "./popLayers";
import { loopInput } from "./textLayers";
import { splitHalves, type Half } from "./splitLayout";
import type { PlannedPop } from "../pops";

/** A split shot's caption sits where a phone Reel's does: the band. */
export const splitCaptionLayout = (): Layout => layoutFor("reel", "phone");

/**
 * A laptop clip in a split is shown whole, a third of it panels. The part of the screen the shot pointed the camera at
 * from its first frame (a `focus` before anything else) is cut out of it instead, so the map fills the half; a camera
 * that moves on in a split is still ignored. Null for a clip that did not do that, or is not a laptop.
 */
export function splitCrop(shot: RecordedShot): { x: number; y: number; width: number; height: number } | null {
  const first = [...(shot.camera ?? [])].sort((a, b) => a.t - b.t)[0];
  if (shot.device !== "desktop" || !first || first.t > START_SNAP || first.rect === null) return null;
  const even = (n: number) => 2 * Math.round(n / 2);
  return { x: even(first.rect.x), y: even(first.rect.y), width: even(first.rect.width), height: even(first.rect.height) };
}

export const halvesOf = (top: RecordedShot, bottom: RecordedShot): [Half, Half] =>
  splitHalves(
    { surface: top.device ?? "phone", size: splitCrop(top) ?? sizeOf(top) },
    { surface: bottom.device ?? "phone", size: splitCrop(bottom) ?? sizeOf(bottom) },
  );

function sizeOf(shot: RecordedShot): { width: number; height: number } {
  if (!shot.size) throw new Error(`Shot ${shot.id} is in a split screen but has no recorded size: re-film it.`);
  return shot.size;
}

const SHADOW = "0 20px 50px rgba(43,32,25,.38),0 5px 14px rgba(43,32,25,.22)";

/** The page behind the halves: vellum, with a black rounded plate and shadow under each. */
export function splitBaseCard(file: string, halves: [Half, Half]): Card {
  const { canvas } = splitCaptionLayout();
  const plates = halves.map((h) => `<div class="s" style="left:${h.x}px;top:${h.y}px;width:${h.w}px;height:${h.h}px;border-radius:${h.radius}px"></div>`).join("");
  return { file, width: canvas.width, height: canvas.height, transparent: false, body: plates, css: `.s{position:absolute;background:#000;box-shadow:${SHADOW}}` };
}

/** A white rounded rectangle the size of a half, alpha-merged over the clip to round its corners. */
export function halfMaskCard(file: string, half: Half): Card {
  return { file, width: half.w, height: half.h, transparent: true, body: `<div class="m"></div>`, css: `.m{width:${half.w}px;height:${half.h}px;border-radius:${half.radius}px;background:#fff}` };
}

export const splitCards = (work: string, id: string, halves: [Half, Half]): Card[] => [
  splitBaseCard(join(work, `base-split-${id}.png`), halves),
  halfMaskCard(join(work, `mask-split-${id}-0.png`), halves[0]),
  halfMaskCard(join(work, `mask-split-${id}-1.png`), halves[1]),
];

/** `top` and `bottom` are the clips' files; each holds its own last frame to the shot's length, as a lone clip does. */
export function renderSplitVideo(opts: {
  p: PlannedShot;
  shot: RecordedShot;
  halves: [Half, Half];
  clips: [{ file: string; duration: number }, { file: string; duration: number }];
  /** The crops of the two clips (`splitCrop`), null for a whole clip. */
  crops?: [ReturnType<typeof splitCrop>, ReturnType<typeof splitCrop>];
  work: string;
  out: string;
  pops: PlannedPop[];
}): void {
  const { p, shot, halves, clips, work, out, pops, crops = [null, null] } = opts;
  const L = p.length;
  const layout = splitCaptionLayout();
  const halfGraph = (i: 0 | 1, label: string) => {
    const h = halves[i];
    const hold = L - snapToFrame(clips[i].duration);
    const pad = hold > 0 ? `tpad=stop_mode=clone:stop_duration=${hold},` : "";
    const fill = `scale=${h.w}:${h.h}:force_original_aspect_ratio=increase:out_range=tv,crop=${h.w}:${h.h}`;
    const fit = { contain: `scale=${h.w}:${h.h}:out_range=tv`, cover: fill, top: `${fill}:0:0` }[h.fit];
    const c = crops[i];
    return (
      `[${1 + i}:v]fps=30,${c ? `crop=${c.width}:${c.height}:${c.x}:${c.y},` : ""}${fit},${pad}trim=duration=${L},setpts=PTS-STARTPTS,format=yuva420p[c${i}];` +
      `[${3 + i}:v]format=gray[m${i}];[c${i}][m${i}]alphamerge[${label}]`
    );
  };
  const text = textAndPops(layout, p, shot, work, 5, pops, popCenterY(undefined, true), SPLIT_POP_X);
  ffmpeg([
    ...loopInput(join(work, `base-split-${p.id}.png`), L),
    "-i", clips[0].file,
    "-i", clips[1].file,
    ...loopInput(join(work, `mask-split-${p.id}-0.png`), L),
    ...loopInput(join(work, `mask-split-${p.id}-1.png`), L),
    ...text.inputs,
    "-filter_complex",
    [
      halfGraph(0, "sa"),
      halfGraph(1, "sb"),
      `[0:v][sa]overlay=${halves[0].x}:${halves[0].y}:format=auto[o0]`,
      `[o0][sb]overlay=${halves[1].x}:${halves[1].y}:format=auto[a]`,
      text.graph,
    ].join(";"),
    "-map", "[v]", "-t", String(L), ...INTERMEDIATE, out,
  ]);
}

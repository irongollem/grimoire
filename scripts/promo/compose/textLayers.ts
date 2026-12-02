/** The caption (and where the layout has them the narration and a scene's extra lines) as inputs of a shot's filter graph. */
import { join } from "node:path";
import type { Layout } from "../layouts";
import type { PlannedShot } from "../timeline";
import type { RecordedShot } from "../types";

export const loopInput = (file: string, length: number) => ["-loop", "1", "-framerate", "30", "-t", String(length), "-i", file];

/**
 * The caption, and where the layout has one the narration, as the last inputs of a
 * shot's filter graph (`first` is the index of the first of them), with the graph
 * that lays them over `[a]` and ends in `[<out>]`. `count` is how many inputs it added.
 */
export function textLayers(layout: Layout, p: PlannedShot, shot: RecordedShot, work: string, first: number, out = "v"): { inputs: string[]; count: number; graph: string } {
  const loop = (file: string) => loopInput(file, p.length);
  const c = layout.caption;
  const caption = loop(join(work, `caption-${p.id}.png`));
  if (c.kind === "band") {
    const over = `[a][${first}:v]overlay=0:${c.y}:format=auto`;
    return layout.subtitles
      ? {
          inputs: [...caption, ...loop(join(work, `subtitle-${p.id}.png`))],
          count: 2,
          graph: `${over}[t];[t][${first + 1}:v]overlay=0:${layout.subtitles.y}:format=auto,format=yuv420p[${out}]`,
        }
      : { inputs: caption, count: 1, graph: `${over},format=yuv420p[${out}]` };
  }
  if (c.kind === "panel") return { inputs: caption, count: 1, graph: `[a][${first}:v]overlay=${c.x}:${c.y}:format=auto,format=yuv420p[${out}]` };
  // A lower third (or a scene's title) fades in and out inside its window, so it does not pop on and off.
  const FADE = 0.25;
  const fadeIn = (input: number, [from, to]: [number, number], fade: number, label: string) =>
    `[${input}:v]format=rgba,fade=t=in:st=${from}:d=${fade}:alpha=1,fade=t=out:st=${to - fade}:d=${fade}:alpha=1[${label}]`;
  // A shot may time its own caption: a scene's line arrives with the view it names.
  const layers: { file: string; at: [number, number]; fade: number; x: number; y: number }[] = [
    // A scene's story lines come before its title, one at a time, in the title's place.
    ...(shot.story ?? []).map((line, i) => ({ file: `story-${p.id}-${i}.png`, at: line.at, fade: 0.4, x: c.x, y: c.y })),
    { file: `caption-${p.id}.png`, at: shot.captionAt ?? [c.from, c.to], fade: FADE, x: c.x, y: c.y },
  ];
  if (shot.tagline !== undefined) {
    const slot = c.kind === "title" ? c.tagline : undefined;
    if (slot === undefined) throw new Error(`Shot ${shot.id} has a tagline, and its layout has no slot for one.`);
    // The second line comes in slower than the first: it follows a line already on screen rather than announcing one.
    layers.push({ file: `tagline-${p.id}.png`, at: shot.tagline.at, fade: 0.6, x: slot.x, y: slot.y });
  }
  const fades = layers.map((l, i) => fadeIn(first + i, l.at, l.fade, `l${i}`));
  const overlays = layers.map((l, i) => `[${i === 0 ? "a" : `o${i - 1}`}][l${i}]overlay=${l.x}:${l.y}:format=auto${i === layers.length - 1 ? `,format=yuv420p[${out}]` : `[o${i}]`}`);
  return { inputs: layers.flatMap((l) => loop(join(work, l.file))), count: layers.length, graph: [...fades, ...overlays].join(";") };
}

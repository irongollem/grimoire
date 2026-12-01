/**
 * Camera footage as a shot: a real clip the maintainer filmed, normalized into the same kind of silent 30 fps
 * clip the recorder writes. Nothing of the original travels on: a child may be in the picture or the sound, and a
 * phone writes where it was filmed into the file, so the audio and every tag are dropped here, once, before anything
 * else reads the clip.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { durationOf, ffmpeg } from "./compose/ffmpeg";

export interface FootageSpec {
  file: string;
  from?: number;
  to?: number;
  speed?: number;
}

/** Where a footage shot's source lives: `promo-out/<id>/real/<file>`. */
export function footagePath(episodeDir: string, file: string): string {
  return join(episodeDir, "real", file);
}

/** The cut of the source a shot uses, validated against the clip's length; `duration` is how long it plays. */
export function footageWindow(spec: FootageSpec, sourceDuration: number): { from: number; to: number; speed: number; duration: number } {
  const from = spec.from ?? 0;
  const to = spec.to ?? sourceDuration;
  const speed = spec.speed ?? 1;
  if (!(speed > 0)) throw new Error(`Footage ${spec.file}: speed ${speed} must be above 0.`);
  if (!(from >= 0 && from < to)) throw new Error(`Footage ${spec.file}: from ${from} s to ${to} s is not a cut.`);
  // A hundredth of slack: probed durations are rounded.
  if (to > sourceDuration + 0.01) throw new Error(`Footage ${spec.file}: to ${to} s is past the end of the clip (${sourceDuration.toFixed(2)} s).`);
  return { from, to, speed, duration: (to - from) / speed };
}

/**
 * The ffmpeg arguments: cut, retime, cover-fit to the canvas (ffmpeg turns a phone's rotated clip upright first, from
 * its rotation metadata), no audio, no metadata of any kind.
 */
export function footageArgs(src: string, out: string, w: { from: number; to: number; speed: number }, canvas: { width: number; height: number }): string[] {
  const { width, height } = canvas;
  const vf = `setpts=PTS/${w.speed},fps=30,scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,format=yuv420p`;
  return [
    "-ss", String(w.from), "-t", String(w.to - w.from), "-i", src,
    "-vf", vf,
    "-an",
    "-map_metadata", "-1", "-map_metadata:s:v", "-1", "-map_chapters", "-1",
    "-c:v", "libx264", "-crf", "14", "-preset", "veryfast", "-r", "30", "-movflags", "+faststart", out,
  ];
}

/** Normalizes one footage shot into `out`; throws naming the path when the clip is not there. */
export function filmFootage(episodeDir: string, spec: FootageSpec, canvas: { width: number; height: number }, out: string): { duration: number; size: { width: number; height: number } } {
  const src = footagePath(episodeDir, spec.file);
  if (!existsSync(src)) throw new Error(`Footage not found: ${src}. Put the camera clip there.`);
  const w = footageWindow(spec, durationOf(src));
  ffmpeg(footageArgs(src, out, w, canvas));
  return { duration: durationOf(out), size: canvas };
}

/** A footage shot is cut from a file: it must not also drive a page, and a shot with nothing to show needs one or the other. */
export function checkFootageShot(shot: { id: string; run?: unknown; startAt?: unknown; device?: unknown; account?: unknown; ready?: unknown; footage?: unknown }): void {
  if (shot.footage === undefined) {
    if (shot.run === undefined) throw new Error(`Shot ${shot.id} has neither a run nor footage.`);
    return;
  }
  const clash = (["run", "startAt", "device", "account", "ready"] as const).filter((k) => shot[k] !== undefined);
  if (clash.length > 0) throw new Error(`Shot ${shot.id} is camera footage, so it cannot also have ${clash.join(", ")}: nothing is filmed for it.`);
}

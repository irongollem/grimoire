/**
 * Cuts Ooru's one take for the Map Table Reel into the three pieces the shots play:
 * `npx tsx --tsconfig tsconfig.node.json scripts/promo/setup/map-table-voice.ts [source.mp3]`.
 *
 * The take was made once (`promo:speak`, 1 Dec 2026, inside the approved budget) and is never made again; this only
 * edits it. It is played 12% faster, levelled like speech (a compressor, a gain to about -14.5 LUFS and a limiter at
 * -1.4 dB) and cut in the middle of two of its three pauses, so each piece starts and ends in silence:
 *
 *   tap   "Still describing the room, and then drawing it? Ooh, no."
 *   move  "Move the party. The fog lifts where they can see. On their phones,"
 *   tv    "and on the television."
 *
 * Pieces land in `promo-out/map-table/vo/<shot>.wav`, where the assembler looks for a shot's voice-over.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const SPEED = 1.12;
export const TARGET_LUFS = -14.5;
/** The limiter's ceiling in dB, as the maintainer asked. */
export const CEILING_DB = -1.4;
/** Seconds into the sped-up take where each shot's piece starts; the last runs to the end. Both sit mid-pause (silencedetect). */
export const CUTS: { shot: string; from: number; to: number | null }[] = [
  { shot: "tap", from: 0, to: 3.19 },
  { shot: "move", from: 3.19, to: 8.44 },
  { shot: "tv", from: 8.44, to: null },
];
const FADE = 0.008;

const COMPRESSOR = "acompressor=threshold=-22dB:ratio=3:attack=5:release=80:makeup=1";

/** The take's source and where it was made, relative to the maintainer's main checkout. */
export const DEFAULT_SOURCE = "/Users/jeffrey/Repositories/DnD helper/promo-out/voices/ooru-e4c1e44ba085.mp3";

function integratedLufs(file: string, filter: string): number {
  const run = spawnSync("ffmpeg", ["-hide_banner", "-i", file, "-af", `${filter},ebur128`, "-f", "null", "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const found = [...run.stderr.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop();
  if (!found) throw new Error("Could not measure the take's loudness.");
  return Number(found[1]);
}

/** The chain every piece goes through: faster, compressed, gained so the whole take sits at the target, limited. */
export function voiceChain(gainDb: number): string {
  return `atempo=${SPEED},${COMPRESSOR},volume=${gainDb.toFixed(2)}dB,alimiter=limit=${(10 ** (CEILING_DB / 20)).toFixed(3)}:level=false`;
}

export function cutVoice(source: string, outDir: string): string[] {
  const base = `atempo=${SPEED},${COMPRESSOR}`;
  const gain = TARGET_LUFS - integratedLufs(source, base);
  const chain = voiceChain(gain);
  mkdirSync(outDir, { recursive: true });
  return CUTS.map(({ shot, from, to }) => {
    const out = join(outDir, `${shot}.wav`);
    const length = to === null ? null : to - from;
    const trim = `atrim=start=${from}${to === null ? "" : `:end=${to}`},asetpts=PTS-STARTPTS`;
    const fades = `afade=t=in:d=${FADE}${length === null ? "" : `,afade=t=out:st=${(length - FADE).toFixed(3)}:d=${FADE}`}`;
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", source, "-af", `${chain},${trim},${fades}`, "-ar", "48000", "-ac", "1", out]);
    return out;
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const files = cutVoice(process.argv[2] ?? DEFAULT_SOURCE, resolve("promo-out", "map-table", "vo"));
  console.log(files.join("\n"));
}

/** Word pops as layers of a shot's filter graph: a card per word, scaled in over POP_IN, held, faded out. */
import { join } from "node:path";
import type { Layout } from "../layouts";
import { POP_IN, type PlannedPop } from "../pops";
import type { PlannedShot } from "../timeline";
import type { Pop, RecordedShot } from "../types";
import { INK, type Card } from "./cards";
import { loopInput, textLayers } from "./textLayers";

export const POP_CARD = { width: 900, height: 280 };
/** Where the word's centre sits: Instagram's top 250 px and bottom 340 px are covered by its own interface. */
const SLOT_X = 540;
/** In a split the word sits right of centre: the laptop half's map keeps its action on the left and fog on the right. */
export const SPLIT_POP_X = 720;
const FADE_OUT = 0.15;
const START_SCALE = 0.55;

/**
 * The slot's vertical centre. Under the caption band on a screen (the page's header, rarely what the line is
 * about), lower on a painted scene (whose caption and wordmark fill the top, and whose tagline sits below). On a
 * split screen it sits in the top half, to the right (`SPLIT_POP_X`), where a map's fog is black and the walker is not:
 * on the gap between the halves it covered the phone's header, the turn line the viewer reads there (1 Dec 2026).
 */
export function popCenterY(surface: string | undefined, split: boolean): number {
  if (split) return 560;
  return surface === "scene" ? 1060 : 700;
}

/** The word on a vellum pill with a gold rim, in the captions' own face and colours. */
export function popCard(file: string, word: string): Card {
  const safe = word.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  // About half an em per glyph in Alegreya Sans Bold: size the word to fit the pill's room, between 90 and 170 px.
  const size = Math.max(90, Math.min(170, Math.floor(760 / (Math.max(1, word.length) * 0.52))));
  return {
    file,
    width: POP_CARD.width,
    height: POP_CARD.height,
    transparent: true,
    body: `<div class="w"><div class="pill">${safe}</div></div>`,
    css: `.w{width:${POP_CARD.width}px;height:${POP_CARD.height}px;display:flex;align-items:center;justify-content:center}
    .pill{padding:${Math.round(size * 0.12)}px ${Math.round(size * 0.4)}px;border-radius:9999px;background:rgba(248,244,234,.97);border:6px solid #9a6f1f;
      box-shadow:0 14px 40px rgba(43,32,25,.35);font:700 ${size}px/1.1 'Alegreya Sans',sans-serif;color:${INK};white-space:nowrap}`,
  };
}

export const popFile = (work: string, shotId: string, i: number) => join(work, `pop-${shotId}-${i}.png`);

/** Cards for a shot's pops. */
export const popCards = (work: string, shotId: string, pops: Pop[]): Card[] => pops.map((p, i) => popCard(popFile(work, shotId, i), p.word));

/**
 * Lays the pops over `base` (a label such as `tv`) and ends in `[v]`. `first` is the index of the first pop input.
 * Each pop's stream is shifted to start at its own moment, so `t` in the scale expression is shot time.
 */
export function popLayers(pops: PlannedPop[], base: string, first: number, work: string, shotId: string, cy: number, cx = SLOT_X): { inputs: string[]; graph: string } {
  const inputs = pops.flatMap((p) => loopInput(popFile(work, shotId, p.index), p.end - p.start));
  const parts: string[] = [];
  pops.forEach((p, i) => {
    const u = `min(1,max(0,(t-${p.start.toFixed(3)})/${POP_IN}))`;
    // Ease-out: fast first, settling into place.
    const s = `(${START_SCALE}+${1 - START_SCALE}*(1-(1-${u})*(1-${u})))`;
    parts.push(
      `[${first + i}:v]format=rgba,setpts=PTS+${p.start.toFixed(3)}/TB,` +
        `scale=w='2*trunc(${POP_CARD.width}*${s}/2)':h='2*trunc(${POP_CARD.height}*${s}/2)':eval=frame,` +
        `fade=t=out:st=${Math.max(p.start, p.end - FADE_OUT).toFixed(3)}:d=${FADE_OUT}:alpha=1[pop${i}]`,
    );
    const from = i === 0 ? base : `p${i - 1}`;
    const last = i === pops.length - 1;
    parts.push(`[${from}][pop${i}]overlay=x='${cx}-w/2':y='${cy}-h/2':eof_action=pass:format=auto${last ? ",format=yuv420p[v]" : `[p${i}]`}`);
  });
  return { inputs, graph: parts.join(";") };
}

/** A shot's caption layers with its pops over them: the graph from `[a]` to `[v]`, and the inputs it reads from `first`. */
export function textAndPops(layout: Layout, p: PlannedShot, shot: RecordedShot, work: string, first: number, pops: PlannedPop[], cy: number, cx?: number): { inputs: string[]; graph: string } {
  const text = textLayers(layout, p, shot, work, first, pops.length > 0 ? "tv" : "v");
  if (pops.length === 0) return text;
  const pop = popLayers(pops, "tv", first + text.count, work, p.id, cy, cx);
  return { inputs: [...text.inputs, ...pop.inputs], graph: `${text.graph};${pop.graph}` };
}

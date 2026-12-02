/**
 * Where the two clips of a split screen sit on a Reel's frame, as pure geometry: this shot's clip above, the other's
 * below, a thin gap between, each in a rounded frame: a laptop whole, a phone cut at the bottom so it can be read, or filling its half (footage and
 * painted scenes, cover-fitted). Camera moves do not apply: they are ignored here.
 */
import type { Surface } from "../types";

export interface Half {
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
  /** `contain`: the whole screen, scaled to fit with the page showing round it. `cover`: fills the half, cropping all round; `top`: fills it, keeping the top. */
  fit: "contain" | "cover" | "top";
}

/** The area under the caption band, as the single-clip layouts use it (layouts.ts: the window runs from 430 to 1817). */
const AREA = { x: 60, y: 430, w: 960, h: 1364 };
export const SPLIT_GAP = 24;

const RADIUS: Record<Surface, number> = { phone: 36, tablet: 32, desktop: 18, scene: 28, footage: 28 };

/**
 * A phone shown whole in half a Reel is too small to read, so it is drawn this wide and cut at the bottom: what
 * arrives on it (a handout, a turn, a map) arrives near the top.
 */
const PHONE_W = 760;

interface Clip {
  surface: Surface;
  size: { width: number; height: number };
}

/** The height a clip wants at full width, or null when it takes whatever is left. */
function naturalHeight(c: Clip): number | null {
  return c.surface === "desktop" ? 2 * Math.floor((AREA.w * c.size.height) / c.size.width / 2) : null;
}

/** The two heights: a laptop screen whole at full width, the other clip the rest; otherwise half each. */
function heights(top: Clip, bottom: Clip): [number, number] {
  const total = AREA.h - SPLIT_GAP;
  const a = naturalHeight(top);
  const b = naturalHeight(bottom);
  if (a !== null && b === null && a < total) return [a, total - a];
  if (b !== null && a === null && b < total) return [total - b, b];
  return [total / 2, total / 2];
}

function place(c: Clip, top: number, height: number): Half {
  const { surface, size } = c;
  if (surface === "scene" || surface === "footage") return { x: AREA.x, y: top, w: AREA.w, h: height, radius: RADIUS[surface], fit: "cover" };
  if (surface === "phone") return { x: AREA.x + (AREA.w - PHONE_W) / 2, y: top, w: PHONE_W, h: height, radius: RADIUS.phone, fit: "top" };
  // Even sizes: yuv420p cannot hold an odd one.
  const k = Math.min(AREA.w / size.width, height / size.height);
  const w = 2 * Math.floor((size.width * k) / 2);
  const h = 2 * Math.floor((size.height * k) / 2);
  return { x: AREA.x + Math.round((AREA.w - w) / 2), y: top + Math.round((height - h) / 2), w, h, radius: RADIUS[surface], fit: "contain" };
}

export function splitHalves(top: Clip, bottom: Clip): [Half, Half] {
  const [a, b] = heights(top, bottom);
  return [place(top, AREA.y, a), place(bottom, AREA.y + a + SPLIT_GAP, b)];
}

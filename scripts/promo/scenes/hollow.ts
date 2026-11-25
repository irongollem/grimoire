/**
 * "The Hollow walk at dusk": one of the eight nooks of 24 Nov 2026 (#1276), Sothery. An orchard at dusk, the hedge
 * holding the last of the light, and seven tall cracked porcelain women walking in single file across the grass,
 * left to right. Each walks by a `travel` moment (one long straight path over 14 s) with a slow bob for its step;
 * the camera pans along with the line, slower than they walk, so they progress across the screen. Briefed in
 * ~/Desktop/art-955/scenes/briefs.json (the hollow-* files).
 */
import type { Moment, Point } from "../../../src/lib/bookNook/scene.ts";
import type { ReelScene } from "./reel.ts";

const FRAME = { width: 1080, height: 1920 };
const PLATE = { width: 1536, height: 1024 };
/** A wide plate drawn a little taller than the frame, so the drift and push never show its top or bottom edge. */
const PLATE_DRAWN = 3000;
const k = PLATE_DRAWN / PLATE.width;

/** A point on the plate, in the plate image's own pixels, as a point in the frame (before the camera moves it). */
const on = (x: number, y: number): Point => ({
  x: FRAME.width / 2 + (x - PLATE.width / 2) * k,
  y: FRAME.height / 2 + (y - PLATE.height / 2) * k,
});
/** The camera path's x that centres the view on plate column `x`. */
const look = (x: number) => (x - PLATE.width / 2) * k;

// Measured on the plate and the pictures (25 Nov 2026). The grass band lies across y 520 to 960 and the hedge's foot
// is at y 330; the walkers' robes hide their feet, so each stands on the lowest opaque row of its picture (1526,
// 1521 and 1523 of 1536, at x 448, 397 and 523) and is about 400 plate pixels tall (0.27 of its 1510 painted rows).
const WALKERS = [
  { src: "hollow-one-a.png", foot: { x: 448, y: 1526 } },
  { src: "hollow-one-b.png", foot: { x: 397, y: 1521 } },
  { src: "hollow-one-c.png", foot: { x: 523, y: 1523 } },
] as const;
/** Where the walker at the head of the line starts (plate x), how far apart they walk, and where their feet are. */
const LEAD_START = 330;
const SPACING = 185;
const FEET_Y = 850;
/** How far each walks over its 14 s, in plate pixels: far enough that the last of the line walks into the view. */
const WALK = 1000;
const WALK_SCALE = 0.27;
/** Sizes differ by a few per cent, so seven copies of three pictures do not read as stamps. */
const SIZE_VARY = [1, 0.97, 1.03, 0.98, 1.02, 0.97, 1.01];

/** The view follows the line, slower than it walks: 420 plate pixels while they cover 1000. */
const AT_START = look(470);
const AT_END = look(890);

const walkerFor = (i: number) => {
  const w = WALKERS[i % 3];
  const size = WALK_SCALE * SIZE_VARY[i];
  const start = on(LEAD_START - i * SPACING, FEET_Y);
  const moment: Moment = {
    // A long straight path to the right, a slight downhill towards the viewer.
    change: { kind: "travel", points: [{ x: 0, y: 0 }, { x: WALK * k, y: 40 }] },
    duration: 14,
    hold: 1,
    onTap: false,
    at: 0,
  };
  return {
    kind: "layer" as const,
    id: `walker-${i}`,
    src: w.src,
    depth: 1,
    anchor: { x: w.foot.x / 1024, y: w.foot.y / 1536 },
    at: start,
    width: 1024 * size * k,
    shadow: { rx: 150 * size * 4, ry: 20, opacity: 0.4 },
    // A slow step: three to five pixels, each walker at its own phase.
    motions: [{ kind: "bob" as const, dy: 3 + (i % 3), period: 1.6, phase: (i * 0.37) % 1 }],
    moment,
  };
};

export const hollow: ReelScene = {
  id: "hollow",
  title: "The Hollow walk at dusk",
  size: FRAME,
  loop: 30,
  duration: 15,
  camera: {
    drift: 0.004,
    push: 0.01,
    path: [
      { at: 0, x: AT_START, y: 0 },
      { at: 14, x: AT_END, y: 0 },
      { at: 22, x: AT_END, y: 0 },
    ],
  },
  seed: 1276,
  story: [
    { text: "In the orchard, the hedge holds the last of the light.", at: [0.2, 3.5] },
    { text: "Every dusk, they walk.", at: [3.7, 6.0] },
    { text: "Tall and pale, cracked all over, humming below what your ear can hear.", at: [6.2, 10.3] },
  ],
  caption: "You may walk beside them, if you are quiet.",
  captionAt: [10.5, 15],
  coverAt: 9,
  stack: [
    { kind: "layer", id: "plate", src: "hollow-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(768, 512), width: PLATE_DRAWN },
    // The last light on the hedge, warm and low.
    { kind: "light", at: on(900, 330), depth: 1, radius: 900, color: [255, 190, 100], intensity: 0.12 },
    ...Array.from({ length: 7 }, (_, i) => walkerFor(i)),
    // A few pale petals falling through the dusk.
    { kind: "particles", style: "leaves", area: { ...on(200, 120), w: 1100 * k, h: 760 * k }, depth: 1, count: 16, size: [3, 6], opacity: 0.8, color: [250, 208, 218] },
    // The near trunks, nearer than the line: they slide across it as the view pans.
    { kind: "layer", id: "trunks", src: "hollow-trunks.png", depth: 1.3, anchor: { x: 0.5, y: 0.5 }, at: { x: FRAME.width / 2 + 1.3 * AT_START + 380, y: FRAME.height / 2 }, width: PLATE_DRAWN },
  ],
  grade: { tint: { color: [255, 190, 150], amount: 0.05 }, vignette: 0.35 },
  sound: {
    ambience: [
      // The Settling Lullaby, the Hollow procession's own song (the setting's songbook; the maintainer's recording,
      // on both Kind Country campaigns' soundboards), from 0:09.5: "The dusk is low, the road is white, / the line
      // goes soft and slow" under the walk's first lines, then "The still-keeper has said your name. / Rest now.
      // Here you go." to the end (line times from a transcription, 25 Nov 2026).
      {
        src: "https://cdn.dungeongrimoire.com/sounds/fc8ae595-641f-4127-87ad-03588f3710d1/6759c2e5-864f-4c86-98c8-68ef10000b61.mp3",
        gain: 0.8,
        clip: [9.5, 24.5],
        at: 0,
      },
      // A breath of evening air under it.
      { src: "https://cdn.dungeongrimoire.com/sounds/library/wind/park-wind.ogg", gain: 0.05 },
    ],
  },
};

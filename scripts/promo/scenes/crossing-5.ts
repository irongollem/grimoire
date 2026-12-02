/** "Thank goodness", the fifth episode of The Crossing (1 Dec 2026): Mayor Pim, and a crown that is melting. */
import type { ReelScene } from "./reel.ts";
import { FERRY_TUNE, FRAME, sound, spoken, stage } from "./stage.ts";

const LOOP = 32;
const PUSH = 0.12;
const { on, lookAt, drawn, k } = stage({ k: 1.5, push: PUSH, loop: LOOP });
const SLIP = 11.3;
const PIM_SCALE = 700 / 1522;

export const crossing5: ReelScene = {
  id: "crossing-5",
  title: "Thank goodness",
  size: FRAME,
  loop: LOOP,
  duration: 16,
  camera: { drift: 0.004, push: PUSH, path: [lookAt(0, 480, 760), lookAt(2.5, 500, 840), lookAt(7, 510, 860), lookAt(11, 520, 800), lookAt(22, 520, 800)] },
  seed: 1276,
  story: [
    { text: "You're here. You're here. Oh, you're here. Thank goodness.", at: [0.2, 6.9] },
    { text: "The mayor's crown is sugar.", at: [7.1, 9.6] },
    { text: "It is melting, and nobody says so.", at: [9.8, 12.9] },
  ],
  caption: "Do you?",
  captionAt: [13.2, 16],
  coverAt: 12,
  stack: [
    { kind: "layer", id: "plate", src: "crs5-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: drawn },
    {
      kind: "layer",
      id: "pim",
      src: "crs5-pim.png",
      depth: 1.06,
      anchor: { x: 0.5, y: 1520 / 1536 },
      at: on(520, 1350),
      width: 1024 * PIM_SCALE * k,
      shadow: { rx: 210, ry: 22, opacity: 0.35 },
      motions: [{ kind: "sway", angle: 0.8, period: 2 }],
      moment: { change: { kind: "become", src: "crs5-pim-slipped.png", reveal: { kind: "fade" } }, duration: 0.5, hold: 20, onTap: true, at: SLIP },
    },
    // One drop off the crown, then another.
    ...[8.4, 10.4].map((at, i) => ({
      kind: "layer" as const,
      id: `drop-${i + 1}`,
      src: "crs5-drop.png",
      depth: 1.06,
      anchor: { x: 0.5, y: 0.8 },
      at: on(i === 0 ? 400 : 648, 668),
      width: 64,
      opacity: 0.9,
      moment: { change: { kind: "travel" as const, points: [{ x: 0, y: 0 }, { x: 2, y: 260 }, { x: 4, y: 1900 }] }, duration: 1.6, hold: 20, at },
    })),
  ],
  grade: { tint: { color: [255, 214, 180], amount: 0.06 }, vignette: 0.24 },
  sound: {
    ambience: [
      { src: sound("wind/park-wind.ogg"), gain: 0.08 },
      FERRY_TUNE(16, 16),
      ...spoken([
        { src: "crs5-line-1.wav", at: 0.5, lasts: 6.08 },
        { src: "crs5-line-2.wav", at: 7.2, lasts: 2.26 },
        { src: "crs5-line-3.wav", at: 9.9, lasts: 2.73 },
        { src: "crs5-line-4.wav", at: 13.5, lasts: 0.58 },
      ]),
    ],
  },
};

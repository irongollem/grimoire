/** "One mile", the eighth episode of The Crossing (1 Dec 2026): a milestone carved again, and the number under it. */
import type { ReelScene } from "./reel.ts";
import { FERRY_TUNE, FRAME, sound, spoken, stage } from "./stage.ts";

const LOOP = 28;
const PUSH = 0.3;
const { on, lookAt, drawn, k } = stage({ k: 1.4, push: PUSH, loop: LOOP });
const LIGHT = 6.4;
const STONE = { depth: 1.05, anchor: { x: 0.5, y: 1490 / 1536 }, at: on(300, 1290), width: 1024 * (640 / 1343) * k } as const;

export const crossing8: ReelScene = {
  id: "crossing-8",
  title: "One mile",
  size: FRAME,
  loop: LOOP,
  duration: 12.5,
  camera: { drift: 0.004, push: PUSH, path: [lookAt(0, 470, 700), lookAt(1, 470, 720), lookAt(5, 400, 900), lookAt(20, 390, 910)] },
  seed: 1276,
  story: [
    { text: "Cup Town, one mile.", at: [0.2, 2.7] },
    { text: "The one has been carved again.", at: [2.9, 5.6] },
    { text: "Look at what was there before.", at: [5.9, 8.5] },
  ],
  caption: "Do you turn back?",
  captionAt: [8.9, 12.5],
  coverAt: 8,
  stack: [
    { kind: "layer", id: "plate", src: "crs8-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: drawn },
    { kind: "layer", id: "milestone", src: "crs8-milestone.png", ...STONE, shadow: { rx: 190, ry: 20, opacity: 0.4, dx: -20 } },
    // What was there before: rubbed out, and found again by the low light.
    { kind: "layer", id: "old", src: "crs8-old.png", ...STONE, moment: { change: { kind: "appear", reveal: { kind: "wipe", from: "right" } }, duration: 2.2, hold: 20, onTap: true, at: LIGHT } },
    { kind: "layer", id: "carving", src: "crs8-carving.png", ...STONE },
    { kind: "layer", id: "reeds", src: "crs8-reeds.png", depth: 1.28, anchor: { x: 0.5, y: 1 }, at: on(600, 1600), width: 1.05 * drawn, motions: [{ kind: "sway", angle: 0.6, period: 4 }] },
  ],
  grade: { tint: { color: [255, 214, 180], amount: 0.06 }, vignette: 0.24 },
  sound: {
    ambience: [
      { src: sound("wind/park-wind.ogg"), gain: 0.12 },
      FERRY_TUNE(45, 12.5),
      ...spoken([
        { src: "crs8-line-1.wav", at: 0.4, lasts: 2.03 },
        { src: "crs8-line-2.wav", at: 3.0, lasts: 2.1 },
        { src: "crs8-line-3.wav", at: 6.1, lasts: 1.64 },
        { src: "crs8-line-4.wav", at: 9.2, lasts: 1.06 },
      ]),
    ],
  },
};

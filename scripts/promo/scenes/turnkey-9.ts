/**
 * "The gate", the ninth episode of Turnkey (1 Dec 2026): rain on forty feet of open yard, up to a bell, and then it
 * rings and the windows light. Its bell and its rain are made for this scene (`trk9-bell-strokes.wav`, `trk9-rain.wav`).
 */
import type { ReelScene } from "./reel.ts";
import { FRAME, sound, spoken, stage } from "./stage.ts";

const LOOP = 28;
const PUSH = 0.12;
const { on, lookAt, drawn, k } = stage({ k: 1.6, push: PUSH, loop: LOOP });
const RING = 7.5;
// Measured on the painted plate: the bell arch's opening is x 470..610, y 120..405. The bell's picture is 1254 square
// with the headstock's middle at (625, 100); the bell is drawn 130 plate pixels wide.
const BELL_WIDTH = (112 / (772 / 1254)) * k;
const bell = { depth: 1, anchor: { x: 625 / 1254, y: 90 / 1254 }, at: on(540, 205), width: BELL_WIDTH } as const;

export const turnkey9: ReelScene = {
  id: "turnkey-9",
  title: "The gate",
  size: FRAME,
  loop: LOOP,
  duration: 13.5,
  camera: {
    drift: 0.004,
    push: PUSH,
    path: [lookAt(0, 512, 900), lookAt(2.4, 512, 900), lookAt(5.4, 530, 620), lookAt(8.4, 530, 620), lookAt(10.4, 512, 672), lookAt(20, 512, 672)],
  },
  seed: 1276,
  story: [
    { text: "Rain. Forty feet of open yard.", at: [0.2, 4.1] },
    { text: "And a bell that has not rung yet.", at: [4.3, 7.2] },
    { text: "It rings.", at: [7.5, 9.6] },
  ],
  caption: "What do you do?",
  captionAt: [9.9, 13.5],
  coverAt: 9.2,
  stack: [
    {
      kind: "layer",
      id: "plate",
      src: "trk9-plate.png",
      depth: 1,
      anchor: { x: 0.5, y: 0.5 },
      at: on(512, 768),
      width: drawn,
      moment: { change: { kind: "become", src: "trk9-plate-lit.png", reveal: { kind: "fade" } }, duration: 1.4, hold: 20, at: RING + 0.6 },
    },
    // The bell hangs still until it rings; then the one that swings takes its place.
    { kind: "layer", id: "bell", src: "trk9-bell.png", ...bell, moment: { change: { kind: "become", src: "blank-tall.png", reveal: { kind: "fade" } }, duration: 0.08, hold: 20, at: RING } },
    {
      kind: "layer",
      id: "bell-rings",
      src: "trk9-bell.png",
      ...bell,
      motions: [{ kind: "sway", angle: 17, period: 1.2 }],
      moment: { change: { kind: "appear", reveal: { kind: "fade" } }, duration: 0.08, hold: 20, at: RING },
    },
    { kind: "particles", style: "rain", area: { x: -80, y: -200, w: 1240, h: 2300 }, depth: 1.15, count: 320, size: [4, 8], opacity: 0.5, color: [190, 205, 230] },
  ],
  grade: { tint: { color: [170, 180, 210], amount: 0.05 }, vignette: 0.36 },
  sound: {
    ambience: [
      { src: "trk9-rain.wav", gain: 0.1 },
      { src: sound("foley/sfx-100-v2-pack--sfx100v2-thunder-01.ogg"), gain: 0.2, clip: [0, 2.4], at: 3.4 },
      { src: "trk9-bell-strokes.wav", gain: 0.2, clip: [0, 4.9], at: RING },
      ...spoken([
        { src: "trk9-line-1.wav", at: 0.4, lasts: 3.56 },
        { src: "trk9-line-2.wav", at: 4.6, lasts: 2.46 },
        { src: "trk9-line-3.wav", at: 8.1, lasts: 0.98 },
        { src: "trk9-line-4.wav", at: 10.3, lasts: 1.02 },
      ]),
    ],
  },
};

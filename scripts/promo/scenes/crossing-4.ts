/** "The both-ways map", the fourth episode of The Crossing (1 Dec 2026): it turns over in front of you, and one line is wrong. */
import type { ReelScene } from "./reel.ts";
import { FERRY_TUNE, FRAME, sound, spoken, stage } from "./stage.ts";

const LOOP = 30;
const PUSH = 0.5;
const { on, lookAt, drawn, k } = stage({ k: 1.4, push: PUSH, loop: LOOP });
const TURN = 0.6;
// A tiny half circle walked while facing the way it goes: the map starts facing left (so upside down) and ends upright.
const OVER = [{ x: 0, y: 0 }, { x: -6, y: 0 }, { x: -10, y: 4 }, { x: -10, y: 8 }, { x: -6, y: 12 }, { x: 0, y: 12 }];

export const crossing4: ReelScene = {
  id: "crossing-4",
  title: "The both-ways map",
  size: FRAME,
  loop: LOOP,
  duration: 15.5,
  camera: { drift: 0.004, push: PUSH, path: [lookAt(0, 512, 768), lookAt(8, 512, 768), lookAt(10.5, 650, 640), lookAt(22, 655, 640)] },
  seed: 1276,
  story: [
    { text: "Turn it the right way up, and it is good.", at: [0.2, 3.8] },
    { text: "Every street. Every stall.", at: [4.0, 7.2] },
    { text: "And one thin line, in enormous letters: CRACK.", at: [7.5, 12.8] },
  ],
  caption: "Do you go and look?",
  captionAt: [13.1, 15.5],
  coverAt: 12,
  stack: [
    { kind: "layer", id: "plate", src: "crs4-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: drawn },
    {
      kind: "layer",
      id: "map",
      src: "crs4-map-crack.png",
      depth: 1,
      anchor: { x: 0.5, y: 0.507 },
      at: on(512, 768),
      width: 800 * k * 0.86,
      moment: { change: { kind: "travel", points: OVER, turn: true }, duration: 2.6, hold: 24, onTap: true, at: TURN },
    },
    { kind: "layer", id: "compass", src: "crs4-compass.png", depth: 1.12, anchor: { x: 0.5, y: 0.5 }, at: on(790, 1330), width: 300 * k },
  ],
  grade: { tint: { color: [255, 214, 180], amount: 0.06 }, vignette: 0.24 },
  sound: {
    ambience: [
      { src: sound("wind/park-wind.ogg"), gain: 0.06 },
      FERRY_TUNE(58, 15.5),
      { src: sound("foley/sfx-100-v2-pack--sfx100v2-misc-05.ogg"), gain: 0.12, clip: [0, 0.6], at: TURN + 0.3 },
      ...spoken([
        { src: "crs4-line-1.wav", at: 0.6, lasts: 2.93 },
        { src: "crs4-line-2.wav", at: 4.2, lasts: 2.92 },
        { src: "crs4-line-3.wav", at: 7.6, lasts: 4.14 },
        { src: "crs4-line-4.wav", at: 11.9, lasts: 0.71 },
        { src: "crs4-line-5.wav", at: 13.4, lasts: 1.16 },
      ]),
    ],
  },
};

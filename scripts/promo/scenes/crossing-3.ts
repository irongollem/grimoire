/** "The helper", the third episode of The Crossing (1 Dec 2026): Tippin Brimble, and a map that is upside down. */
import type { ReelScene } from "./reel.ts";
import { FERRY_TUNE, FRAME, sound, spoken, stage } from "./stage.ts";

const LOOP = 28;
const PUSH = 0.14;
const { on, lookAt, drawn, k } = stage({ k: 1.62, push: PUSH, loop: LOOP });
const MAP = 7.0;
const TIPPIN_SCALE = 560 / 1495;

export const crossing3: ReelScene = {
  id: "crossing-3",
  title: "The helper",
  size: FRAME,
  loop: LOOP,
  duration: 13,
  camera: { drift: 0.004, push: PUSH, path: [lookAt(0, 470, 800), lookAt(2, 480, 880), lookAt(6, 490, 920), lookAt(20, 490, 920)] },
  seed: 1276,
  story: [
    { text: "Are you them? You have hero faces!", at: [0.2, 3.4] },
    { text: "Tippin Brimble. Junior Explorer.", at: [3.6, 6.6] },
    { text: "His map is upside down.", at: [6.9, 9.5] },
  ],
  caption: "Do you tell him?",
  captionAt: [9.8, 13],
  coverAt: 8.5,
  stack: [
    { kind: "layer", id: "plate", src: "crs3-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: drawn },
    {
      kind: "layer",
      id: "tippin",
      src: "crs3-tippin.png",
      depth: 1.06,
      anchor: { x: 0.49, y: 1505 / 1536 },
      at: on(490, 1290),
      width: 1024 * TIPPIN_SCALE * k,
      shadow: { rx: 170, ry: 20, opacity: 0.35 },
      // Bouncing on his toes.
      motions: [
        { kind: "bob", dy: 7, period: 0.7 },
        { kind: "sway", angle: 1.2, period: 1.4 },
      ],
      moment: { change: { kind: "become", src: "crs3-tippin-map.png", reveal: { kind: "fade" } }, duration: 0.3, hold: 20, onTap: true, at: MAP },
    },
    { kind: "layer", id: "front", src: "crs3-front.png", depth: 1.3, anchor: { x: 0.5, y: 0.5 }, at: on(545, 800), width: 1.02 * drawn },
  ],
  grade: { tint: { color: [255, 214, 180], amount: 0.06 }, vignette: 0.24 },
  sound: {
    ambience: [
      { src: sound("wind/park-wind.ogg"), gain: 0.08 },
      FERRY_TUNE(45, 13),
      { src: sound("foley/sfx-100-pack--bell-02.ogg"), gain: 0.25, clip: [0, 0.8], at: 0.1 },
      ...spoken([
        { src: "crs3-line-1.wav", at: 0.5, lasts: 2.7 },
        { src: "crs3-line-2.wav", at: 3.7, lasts: 2.46 },
        { src: "crs3-line-3.wav", at: 7.1, lasts: 2.18 },
        { src: "crs3-line-4.wav", at: 10.1, lasts: 1.12 },
      ]),
    ],
  },
};

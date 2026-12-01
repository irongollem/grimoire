/** "A voice from the kettle", the seventh episode of The Crossing (1 Dec 2026): the lid lifts, and nobody can be seen. */
import type { ReelScene } from "./reel.ts";
import { FRAME, sound, spoken, stage } from "./stage.ts";

const LOOP = 30;
const PUSH = 0.2;
const { on, lookAt, drawn, k } = stage({ k: 1.6, push: PUSH, loop: LOOP });
const SPEAKS = 7.2;
/** Big enough for a Sippet to sit in, as it is in the book. */
const KETTLE_WIDTH = (480 * 1254) / 1170;

export const crossing7: ReelScene = {
  id: "crossing-7",
  title: "A voice from the kettle",
  size: FRAME,
  loop: LOOP,
  duration: 14.5,
  camera: { drift: 0.004, push: PUSH, path: [lookAt(0, 470, 615), lookAt(1.5, 470, 615), lookAt(6, 690, 622), lookAt(10, 700, 628), lookAt(22, 705, 630)] },
  seed: 1276,
  story: [
    { text: "The curtains are drawn. The stove is cold.", at: [0.2, 4.4] },
    { text: "Something speaks from inside.", at: [4.5, 7.0] },
    { text: "The mayor's crown was different yesterday.", at: [7.2, 11.0] },
  ],
  caption: "Do you answer it?",
  captionAt: [11.2, 14.5],
  coverAt: 8,
  stack: [
    { kind: "layer", id: "plate", src: "crs7-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: drawn },
    {
      kind: "layer",
      id: "kettle",
      src: "crs7-kettle.png",
      depth: 1,
      anchor: { x: 0.48, y: 1165 / 1254 },
      at: on(745, 862),
      width: KETTLE_WIDTH * k,
      shadow: { rx: 250, ry: 22, opacity: 0.55 },
      moment: { change: { kind: "become", src: "crs7-kettle-lid.png", reveal: { kind: "fade" } }, leadIn: 0.5, duration: 0.4, hold: 20, onTap: true, at: SPEAKS - 0.7 },
    },
    { kind: "motes", area: { ...on(560, 430), w: 260 * k, h: 400 * k }, depth: 1, count: 26, size: [1.4, 3], opacity: 0.5, color: [255, 226, 214] },
  ],
  grade: { tint: { color: [200, 180, 200], amount: 0.06 }, vignette: 0.34 },
  sound: {
    ambience: [
      { src: sound("wind/park-wind.ogg"), gain: 0.05 },
      { src: sound("foley/sfx-100-pack--dishes-02.ogg"), gain: 0.3, clip: [0, 0.6], at: SPEAKS - 0.5 },
      ...spoken([
        { src: "crs7-line-1.wav", at: 0.5, lasts: 3.72 },
        { src: "crs7-line-2.wav", at: 4.6, lasts: 2.2 },
        { src: "crs7-line-3.wav", at: 7.3, lasts: 4.0 },
        { src: "crs7-line-4.wav", at: 11.5, lasts: 1.08 },
      ]),
    ],
  },
};

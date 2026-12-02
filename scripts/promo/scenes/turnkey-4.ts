/** "The door ajar", the fourth episode of Turnkey (1 Dec 2026): up the stairs to a blade of moonlight, and what crosses it. */
import type { ReelScene } from "./reel.ts";
import { CELLS, FRAME, sound, spoken, stage } from "./stage.ts";

const LOOP = 30;
const PUSH = 0.3;
const { on, lookAt, drawn, k } = stage({ k: 1.4, push: PUSH, loop: LOOP });
const CROSS = 9.3;
/** The dog is 1213 of his picture's pixels tall; on the lowest steps he stands 360 plate pixels. */
const DOG_SCALE = 360 / 1213;

export const turnkey4: ReelScene = {
  id: "turnkey-4",
  title: "The door ajar",
  size: FRAME,
  loop: LOOP,
  duration: 15,
  camera: { drift: 0.004, push: PUSH, path: [lookAt(0, 512, 830), lookAt(0.8, 512, 830), lookAt(8.5, 480, 735), lookAt(22, 480, 735)] },
  seed: 1276,
  story: [
    { text: "Up the stairs, a hand's width of moonlight.", at: [0.2, 3.9] },
    { text: "Someone left it open.", at: [4.1, 5.9] },
    { text: "Or someone wants you to think so.", at: [6.1, 8.7] },
    { text: "A shadow crosses it.", at: [8.9, 11.3] },
  ],
  caption: "Do you hide, or run?",
  captionAt: [11.6, 15],
  coverAt: 10.2,
  stack: [
    { kind: "layer", id: "plate", src: "trk4-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: drawn },
    { kind: "motes", area: { ...on(380, 520), w: 200 * k, h: 700 * k }, depth: 1, count: 34, size: [1.4, 3.2], opacity: 0.5, color: [214, 226, 255] },
    {
      kind: "layer",
      id: "shadow",
      src: "trk4-shadow-dark.png",
      depth: 1,
      // It falls down the steps from the gap, so it is stretched past the frame's foot and passes from side to side.
      anchor: { x: 0.5, y: 0.04 },
      at: { x: -560, y: on(0, 590).y },
      width: 760,
      moment: { change: { kind: "travel", points: [{ x: 0, y: 0 }, { x: 1080, y: 0 }, { x: 2300, y: 0 }] }, duration: 2.2, hold: 15, at: CROSS },
    },
    {
      kind: "layer",
      id: "dog",
      src: "trk4-dog.png",
      depth: 1.04,
      anchor: { x: 0.45, y: 1225 / 1254 },
      at: on(330, 1335),
      width: 1254 * DOG_SCALE * k,
      shadow: { rx: 110, ry: 16, opacity: 0.45 },
      motions: [{ kind: "sway", angle: 0.5, period: 3 }],
    },
  ],
  grade: { tint: { color: [180, 185, 210], amount: 0.05 }, vignette: 0.36 },
  sound: {
    ambience: [
      ...CELLS,
      { src: sound("foley/sfx-100-pack--door-01.ogg"), gain: 0.22, clip: [0, 1.2], at: 3.3 },
      { src: sound("foley/sfx-100-v2-pack--sfx100v2-footstep-01.ogg"), gain: 0.5, clip: [0, 0.4], at: CROSS + 0.2 },
      { src: sound("foley/sfx-100-v2-pack--sfx100v2-footstep-02.ogg"), gain: 0.5, clip: [0, 0.4], at: CROSS + 1.0 },
      { src: sound("foley/sfx-100-v2-pack--sfx100v2-footstep-01.ogg"), gain: 0.4, clip: [0, 0.4], at: CROSS + 1.8 },
      ...spoken([
        { src: "trk4-line-1.wav", at: 0.3, lasts: 3.36 },
        { src: "trk4-line-2.wav", at: 4.2, lasts: 1.4 },
        { src: "trk4-line-3.wav", at: 6.2, lasts: 2.12 },
        { src: "trk4-line-4.wav", at: 8.9, lasts: 1.52 },
        { src: "trk4-line-5.wav", at: 11.9, lasts: 1.74 },
      ]),
    ],
  },
};

/**
 * "What a dog wants", the second episode of Turnkey, the prison break told in ten nooks (1 Dec 2026). Seen from the
 * cell, through its bars and low down: the dog's collar, the jailer's bread on the table's edge, the dog again, and
 * then he comes to the bars. Painted in ~/Desktop/art-955/scenes/out (the trk2-* files); the tail is the first
 * episode's. Told by the Narrator (`promo:speak`, one take cut by its pauses and levelled to -14.5 LUFS a line).
 */
import type { Point } from "../../../src/lib/bookNook/scene.ts";
import type { ReelScene } from "./reel.ts";

const FRAME = { width: 1080, height: 1920 };
const PLATE = { width: 1024, height: 1536 };
const PLATE_DRAWN = 2048;
const k = PLATE_DRAWN / PLATE.width;

/** A point on the plate, in its own pixels, as a point in the frame (before the camera moves it). */
const on = (x: number, y: number): Point => ({
  x: FRAME.width / 2 + (x - PLATE.width / 2) * k,
  y: FRAME.height / 2 + (y - PLATE.height / 2) * k,
});

const LOOP = 30;
const PUSH = 0.05;
const scaleAt = (t: number) => 1 + PUSH * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / LOOP));
/** Centres plate point (x, y) at `t`: the path is applied before the push scales the room. */
const lookAt = (t: number, x: number, y: number) => ({
  at: t,
  x: (x - PLATE.width / 2) * k * scaleAt(t),
  y: (y - PLATE.height / 2) * k * scaleAt(t),
});

// Measured with a grid on the painted pictures (1 Dec 2026), in their own pixels. The table's top edge runs along
// y 435 from x 0 to 160; the floor is open from y 940 down.
const BREAD_FOOT = { x: 88, y: 446 };
/** The bread picture is 1254 square; its plate spans x 125..1112 and rests at y 880. Drawn 130 plate pixels wide. */
const BREAD_WIDTH = (130 / (987 / 1254)) * k;
const DOG_PAWS = { x: 610, y: 1215 };
/** The waiting dog is 1430 of his picture's pixels tall and 440 plate pixels as drawn. */
const DOG_SCALE = 440 / 1430;
/** The tail's root, behind his haunch on the picture's right, at the floor. */
const TAIL_ROOT = { x: DOG_PAWS.x + (800 - 506) * DOG_SCALE, y: DOG_PAWS.y + (1330 - 1465) * DOG_SCALE };
/** Close by, at a size and place where both his eyes look through one gap between the bars (larger, they hid behind them). */
const NEAR_PAWS = { x: 601, y: 1370 };
const NEAR_SCALE = 0.33;

/** The second he comes to the bars. */
const STEP = 10.7;

export const turnkey2: ReelScene = {
  id: "turnkey-2",
  title: "What a dog wants",
  size: FRAME,
  loop: LOOP,
  duration: 15,
  camera: {
    drift: 0.004,
    push: PUSH,
    // His collar, over to the bread, back to him, and a settle on the place he comes to.
    path: [
      lookAt(0, 560, 950),
      lookAt(2.6, 560, 940),
      lookAt(5.0, 166, 555),
      lookAt(6.4, 166, 555),
      lookAt(8.6, 560, 950),
      lookAt(10.6, 560, 950),
      lookAt(12.2, 560, 960),
      lookAt(23, 560, 960),
    ],
  },
  seed: 1276,
  frame: { style: "stone-bars", fit: "cover", tall: "frame-stone-bars-tall.png", follow: 0.02 },
  story: [
    { text: "His name is on the collar. Turnkey.", at: [0.2, 3.6] },
    { text: "The jailer's bread is just out of reach.", at: [3.9, 7.0] },
    { text: "So is the dog.", at: [7.4, 9.6] },
    { text: "He takes one step closer.", at: [9.9, 12.0] },
  ],
  // Every episode hands the viewer the turn, as a DM does (the maintainer, 1 Dec 2026), never ends on a description.
  caption: "What do you do?",
  captionAt: [12.2, 15],
  coverAt: 13.4,
  stack: [
    { kind: "layer", id: "plate", src: "trk2-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: PLATE_DRAWN },
    { kind: "light", at: on(40, 260), depth: 1, radius: 950, color: [255, 170, 90], intensity: 0.2 },
    {
      kind: "layer",
      id: "bread",
      src: "trk2-bread.png",
      depth: 1,
      anchor: { x: 618 / 1254, y: 880 / 1254 },
      at: on(BREAD_FOOT.x, BREAD_FOOT.y),
      width: BREAD_WIDTH,
    },
    {
      kind: "layer",
      id: "tail",
      src: "cell-tail.png",
      depth: 1,
      anchor: { x: 510 / 1024, y: 530 / 1024 },
      at: on(TAIL_ROOT.x, TAIL_ROOT.y),
      width: 1024 * 0.8 * DOG_SCALE * k,
      motions: [{ kind: "sway", angle: 13, period: 0.8 }],
      moment: { change: { kind: "become", src: "blank-tall.png", reveal: { kind: "fade" } }, duration: 0.4, hold: 15, at: STEP },
    },
    {
      kind: "layer",
      id: "dog",
      src: "trk2-dog-wait.png",
      depth: 1,
      anchor: { x: 506 / 1024, y: 1465 / 1536 },
      at: on(DOG_PAWS.x, DOG_PAWS.y),
      width: 1024 * DOG_SCALE * k,
      shadow: { rx: 130, ry: 20, opacity: 0.5, dx: 16 },
      motions: [{ kind: "sway", angle: 0.5, period: 3.5 }],
      // Where he sat is empty once he has come.
      moment: { change: { kind: "become", src: "blank-tall.png", reveal: { kind: "fade" } }, duration: 0.4, hold: 15, at: STEP },
    },
    {
      kind: "layer",
      id: "near",
      src: "trk2-dog-near.png",
      depth: 1.1,
      anchor: { x: 490 / 1024, y: 1515 / 1536 },
      at: on(NEAR_PAWS.x, NEAR_PAWS.y),
      width: 1024 * NEAR_SCALE * k,
      motions: [{ kind: "sway", angle: 0.4, period: 3.5 }],
      moment: { change: { kind: "appear", reveal: { kind: "fade" } }, duration: 0.4, hold: 15, onTap: true, at: STEP },
    },
    { kind: "motes", area: { ...on(60, 300), w: 420 * k, h: 600 * k }, depth: 1.05, count: 26, size: [1.4, 3.2], opacity: 0.4, color: [255, 220, 170] },
  ],
  grade: { tint: { color: [210, 180, 150], amount: 0.06 }, vignette: 0.32 },
  sound: {
    ambience: [
      { src: "https://cdn.dungeongrimoire.com/sounds/library/dungeon/dungeon-ambience-loop.ogg", gain: 0.2 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/dungeon/water-drip-loop.ogg", gain: 0.12 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/fire/fireplace-loop.ogg", gain: 0.04 },
      // His keys: a touch as the view comes back to him, and again as he steps up.
      { src: "https://cdn.dungeongrimoire.com/sounds/library/town/metal-wood-sfx-pack--keys-03.ogg", gain: 0.25, clip: [0, 0.48], at: 8.9 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/town/metal-wood-sfx-pack--keys-01.ogg", gain: 0.4, clip: [0, 0.6], at: STEP + 0.2 },
      { src: "trk2-line-1.wav", gain: 1, clip: [0, 3.06], at: 0.3 },
      { src: "trk2-line-2.wav", gain: 1, clip: [0, 2.78], at: 4.0 },
      { src: "trk2-line-3.wav", gain: 1, clip: [0, 1.38], at: 7.6 },
      { src: "trk2-line-4.wav", gain: 1, clip: [0, 2.15], at: 9.9 },
      { src: "trk2-line-5.wav", gain: 1, clip: [0, 1.14], at: 12.4 },
    ],
  },
};

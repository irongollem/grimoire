/**
 * "The voice in cell nine", the sixth episode of Turnkey (1 Dec 2026): a door, a hatch, and whoever is behind it.
 */
import type { Moment } from "../../../src/lib/bookNook/scene.ts";
import type { ReelScene } from "./reel.ts";
import { CELLS, FRAME, sound, spoken, stage } from "./stage.ts";

const LOOP = 26;
const PUSH = 0.8;
const { on, lookAt, drawn, k } = stage({ k: 1.38, push: PUSH, loop: LOOP });
const EYES = 2.4;
// Measured on the painted plate: the hatch's opening is x 414..614, y 395..587, its two bars' middles at x 478 and 559.5.
// `trk6-behind` is the prisoner's face cut to that opening, leaning so his eyes fall in two of its gaps.
const DOG_SCALE = 480 / 1441;

const HAND_SCALE = 0.235;
const shows: Moment = { change: { kind: "appear", reveal: { kind: "fade" } }, duration: 0.6, hold: 15, onTap: true };

export const turnkey6: ReelScene = {
  id: "turnkey-6",
  title: "The voice in cell nine",
  size: FRAME,
  loop: LOOP,
  duration: 13,
  camera: { drift: 0.004, push: PUSH, path: [lookAt(0, 512, 800), lookAt(1.5, 512, 800), lookAt(5, 514, 690), lookAt(7, 514, 570), lookAt(9, 514, 500), lookAt(19, 514, 500)] },
  seed: 1276,
  story: [
    { text: "Psst. I heard the teeth.", at: [0.6, 4.0] },
    { text: "I know the way out. I only need a door.", at: [4.3, 8.4] },
  ],
  caption: "Do you turn the key?",
  captionAt: [9.2, 13],
  coverAt: 8,
  stack: [
    { kind: "layer", id: "plate", src: "trk6-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: drawn },
    { kind: "light", at: on(40, 300), depth: 1, radius: 800, color: [255, 170, 90], intensity: 0.16 },
    // He is behind the hatch's bars (cut from the plate), and one fist closes round a bar, in front of it.
    {
      kind: "layer",
      id: "prisoner",
      src: "trk6-behind.png",
      depth: 1,
      anchor: { x: 0.5, y: 0.5 },
      at: on(514, 490),
      width: 212 * k,
      motions: [{ kind: "drift", dx: 2.5, dy: 1.5, period: 6.5 }],
      moment: { ...shows, at: EYES },
    },
    { kind: "layer", id: "bars", src: "trk6-bars.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: drawn },
    { kind: "layer", id: "hand", src: "trk6-hand-right.png", depth: 1, anchor: { x: 0.42, y: 0.5 }, at: on(559.5, 512), width: 318 * HAND_SCALE * k, moment: { ...shows, at: EYES + 0.5 } },
    {
      kind: "layer",
      id: "dog",
      src: "trk6-dog.png",
      // On the floor before the door, whose threshold is at y 1385: nearer, and at the door's own depth but for a hair,
      // or the camera's move lifts his paws into the wood.
      depth: 1.03,
      anchor: { x: 0.46, y: 1500 / 1536 },
      at: on(400, 1478),
      width: 1024 * DOG_SCALE * k,
      shadow: { rx: 190, ry: 24, opacity: 0.6 },
      motions: [{ kind: "sway", angle: 0.5, period: 3.25 }],
    },
  ],
  grade: { tint: { color: [210, 180, 150], amount: 0.06 }, vignette: 0.36 },
  sound: {
    ambience: [
      ...CELLS,
      { src: sound("battle/rpg-sfx-pack--chain-01.ogg"), gain: 0.18, clip: [0, 0.8], at: EYES },
      { src: sound("town/metal-wood-sfx-pack--keys-03.ogg"), gain: 0.25, clip: [0, 0.48], at: 8.7 },
      ...spoken([
        { src: "trk6-line-1.wav", at: 1.0, lasts: 1.95 },
        { src: "trk6-line-2.wav", at: 4.6, lasts: 3.1 },
        { src: "trk6-line-3.wav", at: 9.6, lasts: 2.0 },
      ]),
    ],
  },
};

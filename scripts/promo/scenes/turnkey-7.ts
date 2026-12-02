/**
 * "The jailer comes back", the seventh episode of Turnkey (1 Dec 2026). A glow on the stair, the man behind it, a
 * whistle, and the dog's ears. The passage is a mirrored copy (`trk7-mirrored-plate`), so its stair is on the side the
 * dog looks to. The whistle is made for this scene (`trk7-whistle.wav`); the library has none.
 */
import type { ReelScene } from "./reel.ts";
import { CELLS, FRAME, sound, spoken, stage } from "./stage.ts";

const LOOP = 28;
const PUSH = 0.35;
const { on, lookAt, drawn, k } = stage({ k: 1.35, push: PUSH, loop: LOOP });
const EARS = 7.2;
const JAILER_SCALE = 300 / 1491;
const JAILER = { x: 640, y: 905 };

export const turnkey7: ReelScene = {
  id: "turnkey-7",
  title: "The jailer comes back",
  size: FRAME,
  loop: LOOP,
  duration: 13,
  camera: { drift: 0.004, push: PUSH, path: [lookAt(0, 560, 800), lookAt(9, 570, 800), lookAt(20, 570, 800)] },
  seed: 1276,
  story: [
    { text: "One lantern. Coming down.", at: [0.2, 3.0] },
    { text: "He is whistling for his dog.", at: [3.3, 6.4] },
    { text: "Turnkey's ears go up.", at: [6.7, 9.0] },
  ],
  caption: "Quick. Where do you hide?",
  captionAt: [9.3, 13],
  coverAt: 8.4,
  stack: [
    { kind: "layer", id: "plate", src: "trk7-mirrored-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: drawn },
    // The glow reaches the stair before he does.
    { kind: "light", at: on(JAILER.x - 20, JAILER.y - 190), depth: 1, radius: 460, color: [255, 165, 80], intensity: 0.26 },
    { kind: "light", at: on(JAILER.x - 40, JAILER.y + 60), depth: 1, radius: 700, color: [255, 165, 80], intensity: 0.07 },
    {
      kind: "layer",
      id: "jailer",
      src: "trk7-jailer.png",
      depth: 1,
      anchor: { x: 0.5, y: 1505 / 1536 },
      at: on(JAILER.x, JAILER.y),
      width: 1024 * JAILER_SCALE * k,
      motions: [
        { kind: "sway", angle: 0.9, period: 1.4 },
        { kind: "bob", dy: 4, period: 0.7 },
      ],
      moment: { change: { kind: "appear", reveal: { kind: "fade" } }, duration: 1.6, hold: 20, at: 1.8 },
    },
    {
      kind: "layer",
      id: "dog",
      src: "trk7-dog.png",
      depth: 1.2,
      anchor: { x: 0.5, y: 1385 / 1536 },
      at: { x: 305, y: 1790 },
      width: 720,
      shadow: { rx: 250, ry: 24, opacity: 0.5, dy: -26 },
      motions: [{ kind: "sway", angle: 0.4, period: 3.5 }],
      moment: { change: { kind: "become", src: "trk7-dog-up.png", reveal: { kind: "fade" } }, duration: 0.18, hold: 15, onTap: true, at: EARS },
    },
  ],
  grade: { tint: { color: [180, 185, 210], amount: 0.05 }, vignette: 0.4 },
  sound: {
    ambience: [
      ...CELLS,
      { src: sound("foley/sfx-100-v2-pack--sfx100v2-footstep-01.ogg"), gain: 0.35, clip: [0, 0.4], at: 0.3 },
      { src: sound("foley/sfx-100-v2-pack--sfx100v2-footstep-02.ogg"), gain: 0.35, clip: [0, 0.4], at: 2.5 },
      { src: sound("foley/sfx-100-v2-pack--sfx100v2-footstep-01.ogg"), gain: 0.4, clip: [0, 0.4], at: 3.1 },
      { src: "trk7-whistle.wav", gain: 0.2, clip: [0, 2.8], at: 5.0 },
      { src: sound("town/metal-wood-sfx-pack--keys-03.ogg"), gain: 0.2, clip: [0, 0.48], at: EARS },
      ...spoken([
        { src: "trk7-line-1.wav", at: 0.5, lasts: 2.1 },
        { src: "trk7-line-2.wav", at: 3.4, lasts: 1.76 },
        { src: "trk7-line-3.wav", at: 7.0, lasts: 1.5 },
        { src: "trk7-line-4.wav", at: 9.6, lasts: 1.48 },
      ]),
    ],
  },
};

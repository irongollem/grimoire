/** "STAIN", the sixth episode of The Crossing (1 Dec 2026): three Pellams mop, and it ripples. Nothing is ever seen in it. */
import type { ReelScene } from "./reel.ts";
import { FERRY_TUNE, FRAME, sound, spoken, stage } from "./stage.ts";

const LOOP = 28;
const PUSH = 0.14;
const { on, lookAt, drawn, k } = stage({ k: 1.4, push: PUSH, loop: LOOP });
const RIPPLE = 6.8;
const PELLAM = { src: "crs6-pellam.png", depth: 1, anchor: { x: 0.36, y: 1150 / 1254 } } as const;
/** Three of them, and all three are Pellam: the same picture, as the read-aloud says. */
// Back to front, so the nearer is drawn over the farther.
const PELLAMS = [
  { id: "pellam-1", x: 505, y: 748, height: 220, phase: 0.33 },
  { id: "pellam-2", x: 190, y: 985, height: 300, phase: 0 },
  { id: "pellam-3", x: 470, y: 1140, height: 340, phase: 0.66 },
];

export const crossing6: ReelScene = {
  id: "crossing-6",
  title: "STAIN",
  size: FRAME,
  loop: LOOP,
  duration: 14,
  camera: { drift: 0.004, push: PUSH, path: [lookAt(0, 470, 705), lookAt(2.5, 470, 750), lookAt(6, 470, 780), lookAt(20, 470, 780)] },
  seed: 1276,
  story: [
    { text: "They have put a rope round it, and a sign.", at: [0.2, 3.6] },
    { text: "They mop it every day.", at: [3.8, 6.3] },
    { text: "It ripples. Nobody else is looking.", at: [6.6, 10.0] },
  ],
  caption: "What do you do?",
  captionAt: [10.3, 14],
  coverAt: 8,
  stack: [
    { kind: "layer", id: "plate", src: "crs6-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: drawn },
    // It answers, twice: rings that come and go on the dark, under the mops.
    ...[RIPPLE, RIPPLE + 2.2].map((at, i) => ({
      kind: "layer" as const,
      id: `ripple-${i + 1}`,
      src: "crs6-ripple.png",
      depth: 1,
      anchor: { x: 0.5, y: 535 / 1024 },
      at: on(500, 868),
      width: (i === 0 ? 560 : 760) * k,
      opacity: 0.85,
      moment: { change: { kind: "appear" as const, reveal: { kind: "fade" as const } }, duration: 0.6, hold: 0.5, onTap: true, at },
    })),
    ...PELLAMS.map(({ id, x, y, height, phase }) => ({
      kind: "layer" as const,
      id,
      ...PELLAM,
      at: on(x, y),
      width: ((height * 1254) / 1151) * k,
      shadow: { rx: height * 0.35, ry: height * 0.05, opacity: 0.3 },
      motions: [
        { kind: "sway" as const, angle: 3.2, period: 2, phase },
        { kind: "drift" as const, dx: 5, dy: 1, period: 2, phase },
      ],
    })),
    { kind: "layer", id: "rope", src: "crs6-rope-sign.png", depth: 1.18, anchor: { x: 0.5, y: 905 / 1024 }, at: on(540, 1330), width: 900 * k },
  ],
  grade: { tint: { color: [255, 214, 180], amount: 0.06 }, vignette: 0.24 },
  sound: {
    ambience: [
      { src: sound("wind/park-wind.ogg"), gain: 0.06 },
      FERRY_TUNE(30, 6.8),
      { src: sound("foley/sfx-100-v2-pack--sfx100v2-loop-water-01.ogg"), gain: 0.14, clip: [0, 3], at: RIPPLE },
      ...spoken([
        { src: "crs6-line-1.wav", at: 0.5, lasts: 2.92 },
        { src: "crs6-line-2.wav", at: 4.0, lasts: 2.06 },
        { src: "crs6-line-3.wav", at: 7.3, lasts: 2.6 },
        { src: "crs6-line-4.wav", at: 10.6, lasts: 0.92 },
      ]),
    ],
  },
};

/** "The kennel", the eighth episode of Turnkey (1 Dec 2026): nine sleeping dogs, one who walks in as if he owns the place, and one eye. */
import type { ReelScene } from "./reel.ts";
import { CELLS, FRAME, sound, spoken, stage } from "./stage.ts";

const LOOP = 28;
const PUSH = 0.16;
const { on, lookAt, drawn, k } = stage({ k: 1.35, push: PUSH, loop: LOOP });
const WALK = 3.6;
const EYE = 8.3;
const FLAME_SCALE = 62 / 1200;
const TORCHES = [
  { id: "torch-left", x: 140, y: 516 },
  { id: "torch-right", x: 884, y: 516 },
];

export const turnkey8: ReelScene = {
  id: "turnkey-8",
  title: "The kennel",
  size: FRAME,
  loop: LOOP,
  duration: 13.5,
  camera: { drift: 0.004, push: PUSH, path: [lookAt(0, 512, 790), lookAt(3, 512, 790), lookAt(8, 530, 850), lookAt(20, 530, 850)] },
  seed: 1276,
  story: [
    { text: "Nine more dogs. All asleep.", at: [0.2, 3.5] },
    { text: "Turnkey walks in as if he owns the place.", at: [3.8, 7.2] },
    { text: "One eye opens.", at: [7.5, 9.7] },
  ],
  caption: "Roll for stealth.",
  captionAt: [10.0, 13.5],
  coverAt: 9.4,
  stack: [
    { kind: "layer", id: "plate", src: "trk8-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: drawn },
    ...TORCHES.flatMap(({ id, x, y }) => [
      {
        kind: "layer" as const,
        id,
        src: "cell-flame.png",
        depth: 1,
        anchor: { x: 483 / 1024, y: 1270 / 1536 },
        at: on(x, y),
        width: 1024 * FLAME_SCALE * k,
        motions: [{ kind: "flicker" as const, amount: 0.12, speed: 2.6 }],
      },
      { kind: "light" as const, at: on(x, y - 30), depth: 1, radius: 650, color: [255, 170, 90] as [number, number, number], intensity: 0.15, follows: id },
    ]),
    { kind: "motes", area: { ...on(430, 420), w: 190 * k, h: 620 * k }, depth: 1, count: 34, size: [1.4, 3.2], opacity: 0.45, color: [230, 230, 240] },
    {
      kind: "layer",
      id: "dogs",
      src: "trk8-dogs.png",
      depth: 1.04,
      anchor: { x: 0.5, y: 0.86 },
      at: on(540, 1050),
      width: 520 * k,
      shadow: { rx: 330, ry: 26, opacity: 0.35 },
      // Their breathing.
      motions: [{ kind: "bob", dy: 2, period: 3.5 }],
    },
    {
      kind: "layer",
      id: "turnkey",
      src: "trk8-dog.png",
      depth: 1.1,
      anchor: { x: 0.5, y: 0.97 },
      at: { x: -340, y: on(0, 1150).y },
      width: 500,
      shadow: { rx: 190, ry: 18, opacity: 0.4 },
      motions: [
        { kind: "bob", dy: 7, period: 0.5 },
        { kind: "sway", angle: 1.1, period: 1 },
      ],
      moment: { change: { kind: "travel", points: [{ x: 0, y: 0 }, { x: 430, y: 0 }, { x: 900, y: 0 }] }, duration: 4.2, hold: 20, at: WALK },
    },
    {
      kind: "layer",
      id: "front",
      src: "trk8-front.png",
      depth: 1.3,
      anchor: { x: 0.5, y: 1 },
      at: { x: 430, y: 2060 },
      width: 1250,
      motions: [{ kind: "bob", dy: 3, period: 4.7 }],
      moment: { change: { kind: "become", src: "trk8-front-eye.png", reveal: { kind: "fade" } }, duration: 0.3, hold: 15, onTap: true, at: EYE },
    },
  ],
  grade: { tint: { color: [210, 190, 160], amount: 0.05 }, vignette: 0.36 },
  sound: {
    ambience: [
      ...CELLS.slice(0, 1),
      { src: sound("monster/creature-sfx-pack--snore.ogg"), gain: 0.16, clip: [0, 2.2], at: 0.1 },
      { src: sound("monster/creature-sfx-pack--snore.ogg"), gain: 0.16, clip: [0, 2.2], at: 3.6 },
      { src: sound("town/metal-wood-sfx-pack--keys-03.ogg"), gain: 0.14, clip: [0, 0.48], at: 4.4 },
      { src: sound("town/metal-wood-sfx-pack--keys-04.ogg"), gain: 0.14, clip: [0, 0.48], at: 5.9 },
      ...spoken([
        { src: "trk8-line-1.wav", at: 0.4, lasts: 2.82 },
        { src: "trk8-line-2.wav", at: 4.0, lasts: 2.7 },
        { src: "trk8-line-3.wav", at: 7.6, lasts: 1.5 },
        { src: "trk8-line-4.wav", at: 10.3, lasts: 1.25 },
      ]),
    ],
  },
};

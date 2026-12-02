/**
 * The three episodes of Turnkey whose pictures were made before the story was (1 Dec 2026): the prison cell, the mimic
 * and the night watch, told by the Narrator and given the story's lines. The silent Reels keep their own scenes.
 */
import type { Item, Layer } from "../../../src/lib/bookNook/scene.ts";
import { mimic } from "./mimic.ts";
import { prisonCell } from "./prison-cell.ts";
import type { ReelScene } from "./reel.ts";
import { CELLS, sound, spoken } from "./stage.ts";
import { eyesOf, onCamp, onWood, type Pair, watch } from "./watch.ts";

const cellPath = prisonCell.camera.path ?? [];
/** The cell's own path up to the dog; the story stays with him instead of going on to the door. */
const atDog = cellPath[2];

/** 1: the keys are right there. */
export const turnkey1: ReelScene = {
  ...prisonCell,
  id: "turnkey-1",
  duration: 16,
  camera: {
    ...prisonCell.camera,
    path: [cellPath[0], { ...cellPath[1], at: 1.2 }, { ...atDog, at: 8.2 }, { ...atDog, at: 20 }],
  },
  // The collar his name is on, which episode two reads.
  stack: prisonCell.stack.map((item) => (item.kind === "layer" && item.id === "dog" ? { ...item, src: "trk1-dog.png" } : item)),
  story: [
    { text: "Night in the cells. The torch has burned low.", at: [0.2, 4.2] },
    { text: "The jailer's chair is empty.", at: [4.4, 6.8] },
    { text: "But you are not alone.", at: [7.0, 8.9] },
    { text: "A dog. It has the keys in its mouth.", at: [9.1, 12.6] },
  ],
  caption: "How do you get them?",
  captionAt: [12.8, 16],
  tagline: undefined,
  coverAt: 11,
  sound: {
    ambience: [
      ...CELLS,
      { src: sound("town/metal-wood-sfx-pack--keys-03.ogg"), gain: 0.35, clip: [0, 0.48], at: 8.5 },
      ...spoken([
        { src: "trk1-line-1.wav", at: 0.3, lasts: 3.7 },
        { src: "trk1-line-2.wav", at: 4.5, lasts: 2.12 },
        { src: "trk1-line-3.wav", at: 7.0, lasts: 1.62 },
        { src: "trk1-line-4.wav", at: 9.1, lasts: 3.2 },
        { src: "trk1-line-5.wav", at: 13.0, lasts: 1.15 },
      ]),
    ],
  },
};

/** 5: do you trust that chest? The bite comes on the Narrator's last word before it. */
export const turnkey5: ReelScene = {
  ...mimic,
  id: "turnkey-5",
  story: [
    { text: "Everything they took from you is in this room.", at: [0.2, 3.4] },
    { text: "In a chest.", at: [3.7, 5.1] },
    { text: "Unlocked.", at: [5.4, 7.1] },
    { text: "It opens first.", at: [7.4, 10.2] },
  ],
  caption: "Roll initiative.",
  captionAt: [11.0, 15],
  sound: {
    ambience: [
      ...CELLS,
      ...(mimic.sound?.ambience ?? []).slice(3).map((s) => ({ ...s, gain: s.src.includes("/ai/") ? 0.2 : s.gain * 0.45 })),
      ...spoken([
        { src: "trk5-line-1.wav", at: 0.3, lasts: 2.92 },
        { src: "trk5-line-2.wav", at: 3.8, lasts: 0.96 },
        { src: "trk5-line-3.wav", at: 5.5, lasts: 1.02 },
        { src: "trk5-line-4.wav", at: 7.4, lasts: 1.36 },
        { src: "trk5-line-5.wav", at: 11.2, lasts: 1.58 },
      ]),
    ],
  },
};

const WAKES = 8.2;
/** The camp's depth: he lies in its grass, so he shares it, or the camera's climb lifts him off the ground. */
const CAMP_DEPTH = 1.22;

/**
 * In the dark between the painted trunks only (the clear gaps are x 460..640, 305..345, 375..395 and 672..692): over a
 * trunk they float in front of it. The farther, the smaller and fainter (the maintainer, 1 Dec 2026).
 */
const EYES: Pair[] = [
  { kind: "slit", x: 505, y: 600, width: 92, at: 9.9, opacity: 0.95 },
  { kind: "round", x: 598, y: 708, width: 112, at: 10.6 },
  { kind: "round", x: 323, y: 640, width: 48, at: 11.1, opacity: 0.55 },
  { kind: "slit", x: 520, y: 752, width: 92, at: 11.3, opacity: 0.9 },
  { kind: "round", x: 488, y: 690, width: 60, at: 11.5, opacity: 0.55 },
  { kind: "slit", x: 682, y: 625, width: 30, at: 11.6, opacity: 0.4 },
  { kind: "round", x: 575, y: 592, width: 44, at: 11.7, opacity: 0.4 },
  { kind: "slit", x: 616, y: 772, width: 54, at: 11.8, opacity: 0.6 },
  { kind: "round", x: 484, y: 795, width: 70, at: 11.9, opacity: 0.75 },
  { kind: "slit", x: 386, y: 610, width: 28, at: 12.0, opacity: 0.32 },
  { kind: "round", x: 626, y: 592, width: 32, at: 12.0, opacity: 0.28 },
];
const watchStack: Item[] = [
  ...watch.stack.slice(0, 1),
  ...eyesOf(EYES),
  ...watch.stack.slice(1).filter((item) => !(item.kind === "layer" && item.id.startsWith("eyes-"))),
];
const dog: Layer = {
  kind: "layer",
  id: "dog",
  // With a contact shadow along his own outline: the engine's oval sat under the keys, his lowest point, and left the
  // rest of him floating above it (the maintainer, 1 Dec 2026).
  src: "trk10-dog-grounded.png",
  depth: CAMP_DEPTH,
  anchor: { x: 0.5, y: 983 / 1114 },
  // Nearer than the fire, or the two lie along one line and the clearing goes flat.
  at: onCamp(298, 1128),
  width: 425,
  moment: { change: { kind: "become", src: "trk10-dog-up-grounded.png", reveal: { kind: "fade" } }, duration: 0.25, hold: 15, onTap: true, at: WAKES },
};
/** The clearing's own grass, carried forward over the camp's cut edge, under him and across to the log. */
const ground = [330, 1010].map((x, i): Layer => ({ kind: "layer", id: `ground-${i + 1}`, src: "trk10-ground.png", depth: CAMP_DEPTH, anchor: { x: 0.5, y: 0.5 }, at: onCamp(x, 1142), width: 1150 }));
const LANTERN = { x: 556, y: 648 };
const lanternComes = { change: { kind: "appear", reveal: { kind: "fade" } }, duration: 0.8, hold: 20, at: 12.1 } as const;
const lantern: Layer[] = [
  {
    kind: "layer",
    id: "lantern-glow",
    src: "trk10-glow.png",
    depth: 1,
    anchor: { x: 0.5, y: 0.5 },
    at: onWood(LANTERN.x, LANTERN.y + 8),
    width: 330,
    blend: "screen",
    opacity: 0.6,
    motions: [{ kind: "bob", dy: 5, period: 1.4 }],
    moment: lanternComes,
  },
  {
    kind: "layer",
    id: "lantern",
    src: "trk10-lantern-soft.png",
    depth: 1,
    anchor: { x: 630 / 1254, y: 620 / 1254 },
    at: onWood(LANTERN.x, LANTERN.y),
    width: 200,
    motions: [{ kind: "bob", dy: 5, period: 1.4 }],
    moment: { ...lanternComes, onTap: true },
  },
];
const treesAt = watchStack.findIndex((item) => item.kind === "layer" && item.id === "trees");

/** 10: the night watch, and the end of the escape: eyes, and one lantern among them. */
export const turnkey10: ReelScene = {
  ...watch,
  id: "turnkey-10",
  title: "Eyes in the trees",
  loop: 36,
  duration: 18,
  // Less of a climb and less of a push than the silent watch, and a little to the left, so the dog stays in the picture.
  camera: { ...watch.camera, push: 0.07, path: (watch.camera.path ?? []).map((p) => ({ ...p, x: p.x - 105, y: Math.max(p.y, 70) })) },
  stack: [...watchStack.slice(0, treesAt), ...lantern, ...watchStack.slice(treesAt), ...ground, dog],
  story: [
    { text: "You made it. The fire burns low.", at: [0.2, 4.4] },
    { text: "Turnkey is asleep on your boots.", at: [4.7, 7.4] },
    { text: "Then he isn't.", at: [7.7, 9.3] },
    { text: "Eyes, in the trees. And a lantern.", at: [9.5, 13.5] },
  ],
  // Not a perception roll: they have been seen. The fire and the sword are both in the picture.
  caption: "Do you douse the fire, or draw your sword?",
  captionAt: [13.7, 18],
  coverAt: 13,
  sound: {
    ambience: [
      // The night insects stop as he lifts his head.
      { src: sound("night/cicadas-bed.ogg"), gain: 0.13, clip: [0, 8.1], at: 0 },
      { src: sound("fire/fireplace-loop.ogg"), gain: 0.06 },
      ...spoken([
        { src: "trk10-line-1.wav", at: 0.3, lasts: 4.05 },
        { src: "trk10-line-2.wav", at: 4.9, lasts: 2.3 },
        { src: "trk10-line-3.wav", at: 7.8, lasts: 0.88 },
        { src: "trk10-line-4.wav", at: 9.6, lasts: 3.65 },
        { src: "trk10-line-5.wav", at: 14.0, lasts: 2.74 },
      ]),
    ],
  },
};

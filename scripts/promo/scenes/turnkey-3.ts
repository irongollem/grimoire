/**
 * "The lock", the third episode of Turnkey (1 Dec 2026). The three keys hang close by; the view slides along the cell
 * door to its lock, the dog watching from below; one key goes in, and turns. Painted in ~/Desktop/art-955/scenes/out
 * (the trk3-* files). The lock's pictures are mirrored copies (`trk3-mirrored-*`): they were painted with the bolt
 * shooting left, and on this door the jamb is on the right. Told by the Narrator, levelled to -14.5 LUFS a line.
 */
import type { ReelScene } from "./reel.ts";
import { CELLS, FRAME, spoken, stage } from "./stage.ts";

const LOOP = 26;
const PUSH = 0.06;
const { on, lookAt, drawn, k } = stage({ k: 1.6, push: PUSH, loop: LOOP });

/** Where the view rests: on the keys, and as far right along the door as the plate lets it. */
const AT_KEYS = 352;
const AT_LOCK = 680;

// Measured on the painted pictures (1 Dec 2026), in their own pixels. The door's blank lock plate spans x 567..899
// and y 507..1020; the lock's body is about 800 of its picture's 1254 pixels, centred (mirrored) at (530, 737).
const LOCK_AT = on(733, 765);
const LOCK_WIDTH = 1254 * 0.4 * k;
const lock = { depth: 1, anchor: { x: 530 / 1254, y: 737 / 1254 }, at: LOCK_AT, width: LOCK_WIDTH } as const;

/** The second the key is in the lock, and the second it turns. */
const IN = 9.2;
const TURN = 10.7;

export const turnkey3: ReelScene = {
  id: "turnkey-3",
  title: "The lock",
  size: FRAME,
  loop: LOOP,
  duration: 13,
  camera: {
    drift: 0.004,
    push: PUSH,
    path: [lookAt(0, AT_KEYS, 730), lookAt(4.6, AT_KEYS, 730), lookAt(7.2, AT_LOCK, 760), lookAt(20, AT_LOCK, 760)],
  },
  seed: 1276,
  story: [
    { text: "Three keys on the ring.", at: [0.2, 2.9] },
    { text: "Two of them are loud.", at: [3.2, 5.8] },
  ],
  caption: "Which one do you try?",
  captionAt: [7.0, 13],
  coverAt: 1.5,
  stack: [
    { kind: "layer", id: "plate", src: "trk3-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: drawn },
    { kind: "light", at: on(90, 260), depth: 1, radius: 700, color: [255, 170, 90], intensity: 0.2 },
    // One lock, three pictures: empty, then with the key in, then turned with the bolt drawn back.
    { kind: "layer", id: "empty", src: "trk3-mirrored-lock-empty.png", ...lock, moment: { change: { kind: "become", src: "blank-tall.png", reveal: { kind: "fade" } }, duration: 0.1, hold: 15, at: IN + 0.25 } },
    { kind: "layer", id: "open", src: "trk3-mirrored-lock-open.png", ...lock, moment: { change: { kind: "appear", reveal: { kind: "fade" } }, duration: 0.15, hold: 15, at: TURN } },
    { kind: "layer", id: "key-in", src: "trk3-mirrored-lock.png", ...lock, moment: { change: { kind: "appear", reveal: { kind: "fade" } }, duration: 0.2, hold: TURN - IN - 0.1, onTap: true, at: IN } },
    {
      kind: "layer",
      id: "dog",
      src: "trk3-dog.png",
      depth: 1.2,
      anchor: { x: 0.5, y: 1 },
      at: { x: 640, y: 1960 },
      width: 760,
      motions: [{ kind: "sway", angle: 0.5, period: 3.25 }],
    },
    {
      kind: "layer",
      id: "keys",
      src: "trk3-keys.png",
      // Far nearer than the door, so they have left the view by the time it reaches the lock.
      depth: 1.75,
      anchor: { x: 520 / 1024, y: 30 / 1536 },
      at: { x: 540 + (AT_KEYS - 512) * k * 1.75, y: 600 + (730 - 768) * k * 1.75 },
      width: 800,
      motions: [{ kind: "sway", angle: 3, period: 2.6 }],
    },
  ],
  grade: { tint: { color: [210, 180, 150], amount: 0.06 }, vignette: 0.34 },
  sound: {
    ambience: [
      ...CELLS,
      { src: "https://cdn.dungeongrimoire.com/sounds/library/town/metal-wood-sfx-pack--keys-03.ogg", gain: 0.3, clip: [0, 0.48], at: 0.05 },
      // The loud ones, right after he says so.
      { src: "https://cdn.dungeongrimoire.com/sounds/library/town/metal-wood-sfx-pack--keys-01.ogg", gain: 0.6, clip: [0, 0.7], at: 5.0 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/foley/sfx-100-pack--key-open-01.ogg", gain: 0.5, clip: [0, 0.8], at: IN },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/foley/sfx-100-v2-pack--sfx100v2-lock-open-01.ogg", gain: 0.9, clip: [0, 1], at: TURN - 0.1 },
      ...spoken([
        { src: "trk3-line-1.wav", at: 0.4, lasts: 2.48 },
        { src: "trk3-line-2.wav", at: 3.3, lasts: 1.62 },
        { src: "trk3-line-3.wav", at: 7.2, lasts: 1.54 },
      ]),
    ],
  },
};
